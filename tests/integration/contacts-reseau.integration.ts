import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createItem } from "@/lib/items/items";
import { listEvents } from "@/lib/events/events";
import { addLink, addPersonRole, createMention, declareAffiliation } from "@/domains/crm/identities";
import { recordEncounter } from "@/domains/crm/encounters";
import {
  answerPlacementQuestion,
  arrangeNetwork,
  directLinks,
  myNetwork,
  personNetwork,
  refreshSuggestions,
  setGroupImportance,
  setMainGroup,
  setProximity,
  showOrganization,
} from "@/domains/crm/network";
import { changeListMembers, createContactList, deleteContactList, listContactLists, updateContactList } from "@/domains/crm/directory";
import { createPerson, updatePerson } from "@/domains/crm/people";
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

describe("Groupes d'Alex (16E)", () => {
  const nodeOf = async (key: string) => (await myNetwork(db.pool, NOW)).nodes.find((n) => n.id === ids[key])!;
  let id = "";
  let key = "";

  it("un groupe est une liste de l'annuaire : mêmes membres, sa zone, aucune proximité ni lien changés", async () => {
    const before = { sam: await nodeOf("sam"), lea: await nodeOf("lea") };
    id = (
      await createContactList(
        db.pool,
        { name: "Anciens du camp", kind: "manual", onNetwork: true, personIds: [ids.sam!, ids.lea!, ids.lou!] },
        owner,
      )
    ).id;
    key = `liste:${id}`;
    const view = await myNetwork(db.pool, NOW);
    // Sam (ami) rejoint la zone du groupe ; Léa reste avec le couple, Lou n'est pas dessinée.
    expect(view.zones.find((z) => z.key === key)).toMatchObject({ label: "Anciens du camp", count: 1 });
    const sam = await nodeOf("sam");
    expect(sam).toMatchObject({ groups: [key, "amis"], mainGroup: null, level: before.sam.level, reasons: before.sam.reasons });
    expect(await nodeOf("lea")).toMatchObject({ groups: ["couple", key], level: before.lea.level });
    expect(view.circles).toEqual([
      {
        key,
        listId: id,
        name: "Anciens du camp",
        members: [
          { id: ids.lea, label: "Léa Couple", shown: true },
          { id: ids.lou, label: "Lou Inconnue", shown: false },
          { id: ids.sam, label: "Sam Ami", shown: true },
        ],
      },
    ]);
    expect(view.periphery).toEqual([expect.objectContaining({ id: ids.lou, level: null, group: key })]);
    expect(view.edges).toEqual([]);
    expect((await listContactLists(db.pool)).find((l) => l.id === id)).toMatchObject({ count: 3, onNetwork: true });
    expect((await db.pool.query(`SELECT count(*)::int AS n FROM crm_links`)).rows[0].n).toBe(0);
    expect((await personNetwork(db.pool, ids.sam!, NOW))!.groups.map((g) => g.label)).toEqual(["Anciens du camp", "Amis"]);
  });

  it("le groupe principal se choisit, se défait, et tombe quand la personne quitte le groupe", async () => {
    expect(await setMainGroup(db.pool, { personId: ids.lea!, group: key }, owner)).toEqual({ previous: null });
    expect(await nodeOf("lea")).toMatchObject({ groups: [key, "couple"], mainGroup: key, level: 1 });
    await expect(setMainGroup(db.pool, { personId: ids.pro!, group: key }, owner)).rejects.toThrow("n'est pas dans ce groupe");
    await changeListMembers(db.pool, { listId: id, personIds: [ids.lea!], remove: true }, owner);
    expect(await nodeOf("lea")).toMatchObject({ groups: ["couple"], mainGroup: null });
    await changeListMembers(db.pool, { listId: id, personIds: [ids.lea!] }, owner);
    expect(await setMainGroup(db.pool, { personId: ids.lea!, group: null }, owner)).toEqual({ previous: key });
    const events = await listEvents(db.pool, { type: "crm.network_changed" });
    expect(events.map((e) => (e.payload as { what: string }).what)).toContain("main_group");
    expect(JSON.stringify(events.map((e) => e.payload))).not.toContain(id);
  });

  it("retiré de la carte, il reste dans l'annuaire et retrouve ses réglages", async () => {
    await setGroupImportance(db.pool, { group: key, dimension: "personnelle", importance: "majeur" }, owner);
    await updateContactList(db.pool, { id, onNetwork: false }, owner);
    let view = await myNetwork(db.pool, NOW);
    expect(view.circles).toEqual([]);
    expect(view.otherLists).toEqual([{ id, name: "Anciens du camp", count: 3 }]);
    expect(view.groups.some((g) => g.key === key)).toBe(false);
    await updateContactList(db.pool, { id, onNetwork: true, name: "Camp 2015" }, owner);
    view = await myNetwork(db.pool, NOW);
    expect(view.groups.find((g) => g.key === key)).toMatchObject({ label: "Camp 2015", importance: { personnelle: "majeur" } });
  });

  it("ni liste dynamique, ni nom d'un cercle de SYLAS", async () => {
    const rule = { match: "all" as const, conditions: [{ field: "favorite" as const, value: true as const }] };
    const smart = await createContactList(db.pool, { name: "Favoris", kind: "dynamic", rule }, owner);
    await expect(updateContactList(db.pool, { id: smart.id, onNetwork: true }, owner)).rejects.toThrow("Seule une liste manuelle");
    await expect(createContactList(db.pool, { name: "amis proches", kind: "manual", onNetwork: true }, owner)).rejects.toThrow(
      "existe déjà",
    );
    await expect(updateContactList(db.pool, { id, name: "Famille proche" }, owner)).rejects.toThrow("existe déjà");
    await expect(db.pool.query(`UPDATE crm_lists SET on_network = true WHERE id = $1`, [smart.id])).rejects.toThrow();
    expect((await myNetwork(db.pool, NOW)).otherLists).toEqual([]);
    await deleteContactList(db.pool, smart.id, owner);
  });

  it("supprimé, il emporte ses réglages et aucune fiche", async () => {
    await setMainGroup(db.pool, { personId: ids.sam!, group: key }, owner);
    const people = (await db.pool.query(`SELECT count(*)::int AS n FROM crm_people`)).rows[0].n;
    await deleteContactList(db.pool, id, owner);
    expect(await nodeOf("sam")).toMatchObject({ groups: ["amis"], mainGroup: null });
    expect((await db.pool.query(`SELECT 1 FROM crm_network_groups WHERE group_key = $1`, [key])).rowCount).toBe(0);
    expect((await db.pool.query(`SELECT 1 FROM crm_network_people WHERE main_group IS NOT NULL`)).rowCount).toBe(0);
    expect((await db.pool.query(`SELECT count(*)::int AS n FROM crm_people`)).rows[0].n).toBe(people);
  });
});

describe("Organisations de la carte (16F)", () => {
  const view = () => myNetwork(db.pool, NOW);
  let atelier = "";

  it("membres tirés des fiches : en cours seulement, une fois chacun ; dernier contact daté", async () => {
    // Paul : champ de la fiche et affiliation ; Lou : hors de la carte ; Sam : poste terminé.
    await updatePerson(db.pool, ids.pro!, { organization: "Atelier Fictif" }, owner);
    await declareAffiliation(db.pool, { personId: ids.pro!, organization: "Atelier Fictif", role: "Gérant" }, owner);
    await declareAffiliation(db.pool, { personId: ids.lou!, organization: "Atelier Fictif" }, owner);
    await declareAffiliation(db.pool, { personId: ids.sam!, organization: "Atelier Fictif", past: true }, owner);
    const { nodes, periphery, organizations, zones } = await view();
    atelier = organizations[0]!.id;
    expect(organizations).toEqual([
      {
        id: atelier,
        name: "Atelier Fictif",
        onNetwork: false,
        members: [
          { id: ids.lou, label: "Lou Inconnue", shown: false },
          { id: ids.pro, label: "Paul Bureau", shown: true },
        ],
      },
    ]);
    const node = (key: string) => nodes.find((n) => n.id === ids[key])!;
    expect(node("pro")).toMatchObject({ organizations: [{ id: atelier, label: "Atelier Fictif" }], contactDays: 1 });
    expect(node("sam")).toMatchObject({ organizations: [], contactDays: 2 });
    expect(node("lea").contactDays).toBeNull();
    expect(periphery.find((p) => p.id === ids.lou)).toMatchObject({ organizations: [{ id: atelier }], contactDays: null });
    // Rien n'est montré sans le choix d'Alex.
    expect(zones.some((z) => z.key.startsWith("organisation:"))).toBe(false);
  });

  it("montrée : sa zone, sans toucher ni proximité ni fiche ; retirée, elle retrouve ses réglages", async () => {
    const key = `organisation:${atelier}`;
    const before = (await view()).nodes.find((n) => n.id === ids.pro)!;
    await showOrganization(db.pool, { organizationId: atelier, onNetwork: true }, owner);
    await setGroupImportance(db.pool, { group: key, dimension: "professionnelle", importance: "majeur" }, owner);
    let now = await view();
    const after = now.nodes.find((n) => n.id === ids.pro)!;
    expect(after).toMatchObject({ level: before.level, reasons: before.reasons, groups: [key, ...before.groups] });
    expect(now.zones.find((z) => z.key === key)).toMatchObject({ label: "Atelier Fictif", count: 1 });
    expect((await personNetwork(db.pool, ids.pro!, NOW))!.groups[0]).toMatchObject({ key, label: "Atelier Fictif" });
    await showOrganization(db.pool, { organizationId: atelier, onNetwork: false }, owner);
    expect((await view()).nodes.find((n) => n.id === ids.pro)!.groups).toEqual(before.groups);
    await showOrganization(db.pool, { organizationId: atelier, onNetwork: true }, owner);
    now = await view();
    expect(now.groups.find((g) => g.key === key)!.importance).toEqual({ professionnelle: "majeur" });
    await showOrganization(db.pool, { organizationId: atelier, onNetwork: false }, owner);
    const events = await listEvents(db.pool, { type: "crm.network_changed" });
    expect(events.map((e) => (e.payload as { what: string }).what)).toContain("organization_shown");
    expect(JSON.stringify(events.map((e) => e.payload))).not.toContain("Atelier");
  });

  it("une organisation archivée ou inconnue ne se montre pas", async () => {
    await expect(showOrganization(db.pool, { organizationId: ids.pro!, onNetwork: true }, owner)).rejects.toThrow("introuvable");
    await db.pool.query(`UPDATE items SET archived_at = now() WHERE id = $1`, [atelier]);
    await expect(showOrganization(db.pool, { organizationId: atelier, onNetwork: true }, owner)).rejects.toThrow("introuvable");
    expect((await view()).organizations).toEqual([]);
    await db.pool.query(`UPDATE items SET archived_at = NULL WHERE id = $1`, [atelier]);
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
