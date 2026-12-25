import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createItem } from "@/lib/items/items";
import { listEvents } from "@/lib/events/events";
import { addLink, addPersonRole, createMention } from "@/domains/crm/identities";
import { recordEncounter } from "@/domains/crm/encounters";
import {
  answerPlacementQuestion,
  arrangeNetwork,
  directLinks,
  myNetwork,
  personNetwork,
  refreshSuggestions,
  setGroupImportance,
  setProximity,
} from "@/domains/crm/network";
import { createPerson } from "@/domains/crm/people";
import { createTestDatabase, type TestDatabase } from "../support/database";

/**
 * Communication V7, étape 09B (C10) sur des données fictives : cercles et couronnes de « Mon réseau », choix
 * manuel qui l'emporte et s'annule, importance des groupes, liens validés seulement (lus dans les deux sens), vue
 * d'une fiche centrée sur la personne, toi identifiable, développement au degré suivant.
 */
let db: TestDatabase;
const owner = "owner" as const;
const NOW = new Date("2026-12-22T12:00:00Z");
const ids: Record<string, string> = {};

async function exchanges(personId: string, days: number[]) {
  for (const d of days) {
    const mail = await createItem(
      db.pool,
      { kind: "mail", title: `Mail ${personId}-${d}`, source: "gmail-n", externalId: `${personId}-${d}` },
      owner,
    );
    await db.pool.query(`INSERT INTO crm_interactions (person_item_id, occurred_at, kind, source_item_id) VALUES ($1, $2, $3, $4)`, [
      personId,
      new Date(NOW.getTime() - d * 86_400_000),
      d % 2 ? "mail_sent" : "mail_received",
      mail.id,
    ]);
  }
}

beforeAll(async () => {
  db = await createTestDatabase("reseau");
  for (const [key, given, family] of [
    ["lea", "Léa", "Couple"],
    ["sam", "Sam", "Ami"],
    ["pro", "Paul", "Bureau"],
    ["lou", "Lou", "Inconnue"],
    ["camille", "Camille", "Mère"],
  ] as const)
    ids[key] = (await createPerson(db.pool, { givenName: given, familyName: family, inICloud: false }, owner)).id;
  await addPersonRole(db.pool, { personId: ids.lea!, typeId: "partenaire-vie" }, owner);
  await addPersonRole(db.pool, { personId: ids.sam!, typeId: "ami" }, owner);
  await addPersonRole(db.pool, { personId: ids.pro!, typeId: "collegue" }, owner);
  await addPersonRole(db.pool, { personId: ids.camille!, typeId: "connaissance" }, owner);
  // Sam : des échanges réguliers et des rencontres ; Paul : beaucoup de mails, rien de personnel.
  await exchanges(ids.sam!, [2, 9, 16, 23, 30, 37, 44, 51, 58, 65, 72, 79, 86, 120, 150, 180, 210, 240, 270, 300]);
  for (const d of [5, 40, 80, 120, 160, 200])
    await recordEncounter(
      db.pool,
      { personIds: [ids.sam!], occurredAt: new Date(NOW.getTime() - d * 86_400_000).toISOString(), place: "Bruxelles" },
      owner,
    );
  await exchanges(
    ids.pro!,
    [1, 3, 5, 7, 9, 11, 13, 15, 17, 19, 21, 23, 25, 27, 29, 31, 33, 35, 37, 39, 60, 100, 130, 160, 190, 220, 250, 280, 310, 340],
  );
});
afterAll(async () => {
  await db?.drop();
});

describe("Mon réseau", () => {
  it("couronnes suggérées et explicables ; à préciser compté à part ; zones par cercle", async () => {
    const view = await myNetwork(db.pool, NOW);
    const node = (key: string) => view.nodes.find((n) => n.id === ids[key]);
    expect(node("lea")).toMatchObject({ level: 1, groups: ["couple"], manual: false });
    expect(node("sam")!.level).toBe(2);
    expect(node("sam")!.reasons).toEqual(expect.arrayContaining(["Type déclaré : Ami", "Rencontres confirmées sur 12 mois : 6"]));
    expect(node("pro")!.level).toBe(3);
    expect(node("pro")!.reasons.join(" ")).toMatch(/seulement professionnelle/);
    expect(node("camille")!.level).toBe(4);
    expect(node("lou")).toBeUndefined();
    expect(view.periphery).toEqual([expect.objectContaining({ id: ids.lou, level: null })]);
    expect(view.nodes[0]).toMatchObject({ id: "moi", kind: "me" });
    expect(view.zones.map((z) => z.label)).toEqual(["Couple", "Amis", "Connaissances", "Relations professionnelles"]);
    // Être dans des groupes ne crée aucun lien entre personnes.
    expect(view.edges).toEqual([]);
  });

  it("le choix d'Alex l'emporte, se défait, et ne touche à aucun lien ; l'importance d'un groupe se règle par dimension", async () => {
    const result = await setProximity(db.pool, { personId: ids.pro!, level: 2 }, owner);
    expect(result).toEqual({ previous: null, previousPosition: null, level: 2 });
    let pro = (await myNetwork(db.pool, NOW)).nodes.find((n) => n.id === ids.pro)!;
    expect(pro).toMatchObject({ level: 2, manual: true, suggestedLevel: 3 });
    expect(pro.reasons[0]).toBe("Placée à la main dans « Très proche » ; la suggestion serait « Relation régulière ».");
    expect((await setProximity(db.pool, { personId: ids.pro!, level: null }, owner)).previous).toBe(2);
    pro = (await myNetwork(db.pool, NOW)).nodes.find((n) => n.id === ids.pro)!;
    expect(pro).toMatchObject({ level: 3, manual: false });
    await expect(setProximity(db.pool, { personId: ids.pro!, level: 7 as never }, owner)).rejects.toThrow();

    await setGroupImportance(db.pool, { group: "amis", dimension: "personnelle", importance: "majeur" }, owner);
    await setGroupImportance(db.pool, { group: "amis", dimension: "actuelle", importance: "peripherique" }, owner);
    expect((await myNetwork(db.pool, NOW)).groups.find((g) => g.key === "amis")!.importance).toEqual({
      personnelle: "majeur",
      actuelle: "peripherique",
    });
    await setGroupImportance(db.pool, { group: "amis", dimension: "actuelle", importance: null }, owner);
    expect((await myNetwork(db.pool, NOW)).groups.find((g) => g.key === "amis")!.importance).toEqual({ personnelle: "majeur" });
    const events = (await listEvents(db.pool, { type: "crm.network_changed" })).map((e) => (e.payload as { what: string }).what);
    expect(events).toEqual(expect.arrayContaining(["proximity_set", "proximity_reset", "group_importance"]));
    expect((await db.pool.query(`SELECT count(*)::int AS n FROM crm_links`)).rows[0].n).toBe(0);
  });

  it("la suggestion retenue chaque nuit sert de zone de stabilité ; un choix manuel n'est pas touché", async () => {
    expect((await refreshSuggestions(db.pool, owner, NOW, { dryRun: true })).changed).toBe(4);
    expect((await refreshSuggestions(db.pool, owner, NOW)).changed).toBe(4);
    expect((await refreshSuggestions(db.pool, owner, NOW)).changed).toBe(0);
    const saved = await db.pool.query<{ person_id: string; suggested_level: number }>(
      `SELECT person_id, suggested_level FROM crm_network_people`,
    );
    expect(Object.fromEntries(saved.rows.map((r) => [r.person_id, r.suggested_level]))).toMatchObject({
      [ids.lea!]: 1,
      [ids.sam!]: 2,
      [ids.pro!]: 3,
    });
  });
});

describe("Organiser et questions (16C)", () => {
  const nodeOf = async (key: string) => (await myNetwork(db.pool, NOW)).nodes.find((n) => n.id === ids[key])!;

  it("déplacer ne change que la place à l'écran ; annuler et remettre en place", async () => {
    const start = await nodeOf("sam");
    expect(start.moved).toBe(false);
    const first = await arrangeNetwork(db.pool, { places: [{ personId: ids.sam!, position: { x: 300, y: -40 } }] }, owner);
    expect(first.previous).toEqual([{ personId: ids.sam, position: null }]);
    expect(await nodeOf("sam")).toMatchObject({ x: 300, y: -40, moved: true, level: start.level, manual: false, reasons: start.reasons });
    const second = await arrangeNetwork(db.pool, { places: [{ personId: ids.sam!, position: { x: 1, y: 0 } }] }, owner);
    expect(second.previous[0]!.position).toEqual({ x: 300, y: -40 });
    // Jamais sur le portrait d'Alex.
    expect(await nodeOf("sam")).toMatchObject({ x: 60, y: 0 });
    await arrangeNetwork(db.pool, { places: first.previous }, owner);
    expect(await nodeOf("sam")).toMatchObject({ x: start.x, y: start.y, moved: false });
    await expect(arrangeNetwork(db.pool, { places: [{ personId: ids.sam!, position: { x: 900, y: 0 } }] }, owner)).rejects.toThrow();
    const unknown = "00000000-0000-4000-8000-000000000000";
    await expect(arrangeNetwork(db.pool, { places: [{ personId: unknown, position: null }] }, owner)).rejects.toThrow("Fiche introuvable");
  });

  it("changer la proximité rend la bulle à sa couronne, sauf si sa place est gardée", async () => {
    await arrangeNetwork(db.pool, { places: [{ personId: ids.sam!, position: { x: 300, y: 0 } }] }, owner);
    const moved = await setProximity(db.pool, { personId: ids.sam!, level: 1 }, owner);
    expect(moved).toEqual({ previous: null, previousPosition: { x: 300, y: 0 }, level: 1 });
    const placed = await nodeOf("sam");
    expect(placed).toMatchObject({ level: 1, moved: false });
    expect(Math.round(Math.hypot(placed.x, placed.y))).toBe(120);
    await setProximity(db.pool, { personId: ids.sam!, level: 1, position: { x: 0, y: 130 } }, owner);
    expect(await nodeOf("sam")).toMatchObject({ level: 1, x: 0, y: 130, moved: true });
    await setProximity(db.pool, { personId: ids.sam!, level: null }, owner);
    expect(await nodeOf("sam")).toMatchObject({ manual: false, moved: false });
  });

  it("une question concrète, une seule fois : « non » ne change rien, « oui » fixe la couronne", async () => {
    const asked = async () => (await myNetwork(db.pool, NOW)).questions;
    expect(await asked()).toEqual([
      {
        personId: ids.pro,
        question: "proche",
        level: 2,
        text: "Tu échanges souvent avec Paul Bureau, dans un cadre professionnel ou associatif. Est-ce aussi une personne proche ?",
      },
    ]);
    await answerPlacementQuestion(db.pool, { personId: ids.pro!, question: "proche", level: null }, owner);
    expect(await asked()).toEqual([]);
    expect(await nodeOf("pro")).toMatchObject({ level: 3, manual: false });
    await db.pool.query("UPDATE crm_network_people SET questions_closed = '{}'");
    const yes = await answerPlacementQuestion(db.pool, { personId: ids.pro!, question: "proche", level: 2 }, owner);
    expect(yes).toEqual({ previous: null, previousPosition: null });
    expect(await nodeOf("pro")).toMatchObject({ level: 2, manual: true });
    await setProximity(db.pool, { personId: ids.pro!, level: null }, owner);
    expect(await asked()).toEqual([]);
    const events = (await listEvents(db.pool, { type: "crm.network_changed" })).map((e) => (e.payload as { what: string }).what);
    expect(events).toEqual(expect.arrayContaining(["arranged", "arrangement_reset", "question_answered"]));
    expect((await db.pool.query(`SELECT count(*)::int AS n FROM crm_links`)).rows[0].n).toBe(0);
  });
});

describe("Vue Relationnelle d'une fiche", () => {
  it("centrée sur la personne : liens validés lus dans les deux sens, mentions, toi identifiable ; une suggestion n'apparaît pas", async () => {
    await addLink(db.pool, { from: { personId: ids.camille! }, to: { personId: ids.lou! }, typeId: "parent" }, owner);
    const aunt = await createMention(db.pool, { label: "Sœur de Camille" }, owner);
    await addLink(db.pool, { from: { mentionId: aunt.id }, to: { personId: ids.camille! }, typeId: "frere-soeur" }, owner);
    await addLink(db.pool, { from: { personId: ids.camille! }, to: { personId: ids.sam! }, typeId: "ami", validation: "suggested" }, owner);

    const view = (await personNetwork(db.pool, ids.camille!, NOW))!;
    expect(view.center.id).toBe(ids.camille);
    expect(view.forMe).toEqual({ roles: ["Connaissance"], level: 4, manual: false });
    expect(view.neighbours.map((n) => [n.label, n.kind])).toEqual([
      ["Lou Inconnue", "person"],
      ["Sœur de Camille", "mention"],
    ]);
    expect(view.edges.map((e) => e.text)).toEqual(
      expect.arrayContaining([
        "Camille Mère est parent de Lou Inconnue · Lou Inconnue est enfant de Camille Mère",
        "Sœur de Camille et Camille Mère : frère ou sœur",
      ]),
    );
    for (const n of view.neighbours) expect(Math.round(Math.hypot(n.x, n.y))).toBe(200);

    // Le degré suivant, sur demande : les liens de Lou (Camille seulement, donc rien de nouveau au-delà).
    const lou = (await directLinks(db.pool, ids.lou!, NOW))!;
    expect(lou.neighbours.map((n) => n.id)).toEqual([ids.camille]);
    expect(await personNetwork(db.pool, "pas-un-identifiant", NOW)).toBeNull();
    // Deux personnes reliées et toutes deux dessinées : le lien apparaît aussi dans « Mon réseau ».
    await addPersonRole(db.pool, { personId: ids.lou!, typeId: "ami" }, owner);
    const mine = await myNetwork(db.pool, NOW);
    expect(mine.edges.map((e) => [e.a, e.b])).toEqual([[ids.camille, ids.lou]]);
  });
});
