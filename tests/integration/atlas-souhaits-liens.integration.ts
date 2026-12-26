import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runAction } from "@/actions/run";
import { setModuleEnabled } from "@/lib/modules/settings";
import { mergePeople, undoMerge } from "@/domains/crm/merge";
import { createPerson } from "@/domains/crm/people";
import { tripCompanions } from "@/domains/travel/companions";
import { MAX_WISH_LINKS, wishCompanionNames, wishExtras } from "@/domains/travel/wish-extras";
import { getWish } from "@/domains/travel/wishes";
import { createTestDatabase, type TestDatabase } from "../support/database";

/**
 * Liens et compagnons d'un souhait, contre une vraie base : ce qu'on accepte comme lien, qui peut être compagnon,
 * ce qui suit le souhait quand il devient un voyage, quand deux fiches fusionnent, quand il est retiré.
 * Lieux, personnes et adresses fictifs (`example.test`).
 */
let db: TestDatabase;
const owner = { kind: "owner" } as const;
const run = <N extends Parameters<typeof runAction>[2]>(name: N, input: unknown) => runAction(db.pool, owner, name, input as never);
const wish = async (name: string, extra: Record<string, unknown> = {}) =>
  (await run("travel.wish.create", { name, ...extra })).id as string;
const events = async () =>
  (await db.pool.query<{ payload: unknown }>(`SELECT payload FROM events WHERE type = 'travel.wish_extras_changed' ORDER BY id`)).rows.map(
    (r) => r.payload,
  );
let ada = "";
let bo = "";

beforeAll(async () => {
  db = await createTestDatabase("atlas_souhaits_liens");
  ada = (await createPerson(db.pool, { givenName: "Ada", familyName: "Fictive" }, "owner")).id;
  bo = (await createPerson(db.pool, { givenName: "Bo", familyName: "Fictif" }, "owner")).id;
});
afterAll(async () => {
  await db?.drop();
});

describe("liens d'un souhait", () => {
  let place = "";

  it("garde une adresse http ou https, avec son libellé, dans l'ordre d'ajout", async () => {
    place = await wish("Baie Fictive");
    await run("travel.wish.link.add", { id: place, link: { url: "https://voyage.example.test/baie?onglet=1", label: "  Le guide  " } });
    await run("travel.wish.link.add", { id: place, link: { url: "http://refuge.example.test/" } });
    expect((await wishExtras(db.pool, place)).links).toMatchObject([
      { url: "https://voyage.example.test/baie?onglet=1", label: "Le guide", host: "voyage.example.test" },
      { url: "http://refuge.example.test/", label: null, host: "refuge.example.test" },
    ]);
  });

  it("refuse tout ce qui n'est pas une adresse web sans identifiants", async () => {
    for (const url of [
      "javascript:alert(1)",
      "data:text/html,<p>x</p>",
      "ftp://fichiers.example.test/",
      "file:///etc/passwd",
      "voyage.example.test",
      "https://alex:secret@voyage.example.test/",
      "",
      `https://voyage.example.test/${"a".repeat(2000)}`,
    ])
      await expect(run("travel.wish.link.add", { id: place, link: { url } }), url).rejects.toThrow();
    expect((await wishExtras(db.pool, place)).links).toHaveLength(2);
  });

  it("refuse un doublon, et s'arrête à vingt liens", async () => {
    await expect(run("travel.wish.link.add", { id: place, link: { url: "http://refuge.example.test/" } })).rejects.toThrow(/déjà gardé/);
    for (let i = 2; i < MAX_WISH_LINKS; i++)
      await run("travel.wish.link.add", { id: place, link: { url: `https://voyage.example.test/${i}` } });
    await expect(run("travel.wish.link.add", { id: place, link: { url: "https://voyage.example.test/de-trop" } })).rejects.toThrow(
      /20 liens/,
    );
  });

  it("retire un lien, et seulement depuis son souhait", async () => {
    const other = await wish("Autre Fictif");
    const [first] = (await wishExtras(db.pool, place)).links;
    await expect(run("travel.wish.link.remove", { id: other, linkId: first!.id })).rejects.toThrow(/introuvable/);
    await run("travel.wish.link.remove", { id: place, linkId: first!.id });
    expect((await wishExtras(db.pool, place)).links.map((l) => l.url)).not.toContain("https://voyage.example.test/baie?onglet=1");
  });

  it("un lieu « souhait » sans détail en reçoit un vide ; un lieu qui n'est pas un souhait est refusé", async () => {
    const pin = (await run("travel.place.create", { name: "Cap Fictif" })).id as string;
    await run("travel.place.update", { id: pin, patch: { presence: "wishlist" } });
    await run("travel.wish.link.add", { id: pin, link: { url: "https://voyage.example.test/cap" } });
    expect(await getWish(db.pool, pin, "2026-12-26")).toMatchObject({ stage: "wish", priority: null });
    const plain = (await run("travel.place.create", { name: "Digue Fictive" })).id as string;
    await expect(run("travel.wish.link.add", { id: plain, link: { url: "https://voyage.example.test/digue" } })).rejects.toThrow(
      /pas dans tes souhaits/,
    );
  });

  it("les événements disent quelle liste a bougé, jamais l'adresse", async () => {
    const all = await events();
    expect(all[0]).toEqual({ list: "links", action: "added" });
    expect(all).toContainEqual({ list: "links", action: "removed" });
    expect(JSON.stringify(all)).not.toContain("example.test");
  });
});

describe("compagnons d'un souhait", () => {
  let place = "";

  it("note des personnes du carnet, une fois chacune", async () => {
    place = await wish("Estuaire Fictif", { budget: 600 });
    await run("travel.wish.companion.add", { id: place, companion: { personId: bo } });
    await run("travel.wish.companion.add", { id: place, companion: { personId: ada } });
    expect((await wishExtras(db.pool, place)).companions).toEqual([
      { personId: ada, name: "Ada Fictive" },
      { personId: bo, name: "Bo Fictif" },
    ]);
    await expect(run("travel.wish.companion.add", { id: place, companion: { personId: ada } })).rejects.toThrow(/déjà notée/);
    await expect(
      run("travel.wish.companion.add", { id: place, companion: { personId: "00000000-0000-4000-8000-000000000001" } }),
    ).rejects.toThrow(/introuvable/);
    expect((await wishCompanionNames(db.pool))![place]).toEqual(["Ada Fictive", "Bo Fictif"]);
  });

  it("module Contacts éteint : rien n'est lu, rien ne s'ajoute ; les liens restent", async () => {
    await run("travel.wish.link.add", { id: place, link: { url: "https://voyage.example.test/estuaire" } });
    await setModuleEnabled(db.pool, "crm", false, "owner");
    expect(await wishExtras(db.pool, place)).toMatchObject({ companions: null, links: [{ host: "voyage.example.test" }] });
    expect(await wishCompanionNames(db.pool)).toBeNull();
    await expect(run("travel.wish.companion.add", { id: place, companion: { personId: ada } })).rejects.toThrow(/Contacts est éteint/);
    await setModuleEnabled(db.pool, "crm", true, "owner");
  });

  it("le souhait devenu un voyage : ses compagnons sont les accompagnants du voyage", async () => {
    await run("travel.wish.companion.remove", { id: place, personId: bo });
    const tripId = (await run("travel.wish.plan", { id: place, plan: {} })).id as string;
    expect((await tripCompanions(db.pool, tripId)).map((c) => [c.name, c.stopId])).toEqual([["Ada Fictive", null]]);
    // Le souhait garde sa liste : le fil reste lisible.
    expect((await wishExtras(db.pool, place)).companions).toEqual([{ personId: ada, name: "Ada Fictive" }]);
  });

  it("retirer un compagnon inconnu est refusé ; l'événement ne nomme personne", async () => {
    await expect(run("travel.wish.companion.remove", { id: place, personId: bo })).rejects.toThrow(/introuvable/);
    const all = await events();
    expect(all).toContainEqual({ list: "companions", action: "added" });
    expect(all).toContainEqual({ list: "companions", action: "removed" });
    expect(JSON.stringify(all)).not.toMatch(/Ada|Bo Fictif/);
  });
});

describe("liens et compagnons suivent le souhait", () => {
  it("fusion de deux fiches : le souhait repris par la fiche gardée arrive avec ses liens et ses compagnons", async () => {
    const keep = (await run("travel.place.create", { name: "Fjord Fictif" })).id as string;
    const other = await wish("Fjord Fictif", { priority: 1 });
    await run("travel.wish.link.add", { id: other, link: { url: "https://voyage.example.test/fjord" } });
    await run("travel.wish.companion.add", { id: other, companion: { personId: bo } });
    const done = await run("travel.place.merge", { id: keep, merge: { otherId: other } });
    expect(done).toMatchObject({ wish: "moved" });
    expect(await wishExtras(db.pool, keep)).toMatchObject({
      links: [{ url: "https://voyage.example.test/fjord" }],
      companions: [{ personId: bo }],
    });
    expect((await db.pool.query(`SELECT 1 FROM travel_wish_links WHERE place_id = $1`, [other])).rowCount).toBe(0);
  });

  it("fusion quand la fiche gardée a déjà son souhait : ceux de l'autre partent avec elle", async () => {
    const keep = await wish("Gorge Fictive");
    const other = await wish("Gorge Fictive");
    await run("travel.wish.link.add", { id: keep, link: { url: "https://voyage.example.test/gardee" } });
    await run("travel.wish.link.add", { id: other, link: { url: "https://voyage.example.test/absorbee" } });
    await run("travel.place.merge", { id: keep, merge: { otherId: other } });
    expect((await wishExtras(db.pool, keep)).links.map((l) => l.url)).toEqual(["https://voyage.example.test/gardee"]);
    expect((await db.pool.query(`SELECT 1 FROM travel_wish_links WHERE url = 'https://voyage.example.test/absorbee'`)).rowCount).toBe(0);
  });

  it("retirer un lieu des souhaits efface ses liens et ses compagnons", async () => {
    const place = await wish("Halte Fictive");
    await run("travel.wish.link.add", { id: place, link: { url: "https://voyage.example.test/halte" } });
    await run("travel.wish.companion.add", { id: place, companion: { personId: ada } });
    await run("travel.wish.remove", { id: place });
    expect(await wishExtras(db.pool, place)).toEqual({ links: [], companions: [] });
    expect((await db.pool.query(`SELECT 1 FROM travel_wish_companions WHERE place_id = $1`, [place])).rowCount).toBe(0);
  });

  it("fusion de deux fiches du carnet : le compagnon suit la fiche gardée, une fois par souhait, et l'annulation le rend", async () => {
    const keepId = (await createPerson(db.pool, { givenName: "Dee", familyName: "Fictive" }, "owner")).id;
    const dropId = (await createPerson(db.pool, { givenName: "Dee", familyName: "Fictive-Double" }, "owner")).id;
    const alone = await wish("Jetée Fictive");
    const both = await wish("Kiosque Fictif");
    await run("travel.wish.companion.add", { id: alone, companion: { personId: dropId } });
    await run("travel.wish.companion.add", { id: both, companion: { personId: dropId } });
    await run("travel.wish.companion.add", { id: both, companion: { personId: keepId } });
    const merged = await mergePeople(db.pool, { keepId, dropId }, "owner");
    expect((await wishExtras(db.pool, alone)).companions).toEqual([{ personId: keepId, name: "Dee Fictive" }]);
    expect((await wishExtras(db.pool, both)).companions).toEqual([{ personId: keepId, name: "Dee Fictive" }]);
    await undoMerge(db.pool, merged.mergeId, "owner");
    expect((await wishExtras(db.pool, alone)).companions).toEqual([{ personId: dropId, name: "Dee Fictive-Double" }]);
    expect((await wishExtras(db.pool, both)).companions!.map((c) => c.personId).sort()).toEqual([keepId, dropId].sort());
  });

  it("une personne retirée du carnet n'est plus un compagnon affiché", async () => {
    const place = await wish("Île Fictive");
    const cy = (await createPerson(db.pool, { givenName: "Cy", familyName: "Fictif" }, "owner")).id;
    await run("travel.wish.companion.add", { id: place, companion: { personId: cy } });
    await db.pool.query(`UPDATE items SET archived_at = now() WHERE id = $1`, [cy]);
    expect((await wishExtras(db.pool, place)).companions).toEqual([]);
    expect((await wishCompanionNames(db.pool))![place]).toBeUndefined();
  });
});
