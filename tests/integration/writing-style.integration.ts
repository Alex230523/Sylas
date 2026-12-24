import { afterAll, beforeAll, expect, it } from "vitest";
import { runAction } from "@/actions/run";
import { createItem } from "@/lib/items/items";
import { activeStyle, listStyles, styleScopes, stylesFor } from "@/domains/writing/style";
import { createTestDatabase, type TestDatabase } from "../support/database";

/** Étape 13A : les profils de style, contre une vraie base. Données fictives. */
let db: TestDatabase;
const owner = { kind: "owner" } as const;
let n = 0;
async function sent(to: string, contextId: string | null, body: string, o: { folder?: string; subject?: string } = {}) {
  const item = await createItem(db.pool, { kind: "mail", title: "f", source: "f", externalId: `m${++n}`, contextId }, "connector:f");
  await db.pool.query(
    `INSERT INTO mail_messages (item_id, connector_id, provider_id, folder, from_address, to_addresses, subject, body_text, received_at)
     VALUES ($1, 'f', $2, $3, 'alex@example.test', $4, $5, $6, now() - interval '1 day')`,
    [item.id, `m${n}`, o.folder ?? "sent", JSON.stringify([{ name: null, address: to }]), o.subject ?? "Sujet", body],
  );
}
async function person(email: string, typeId: string, contextId: string | null) {
  const item = await createItem(db.pool, { kind: "person", title: email }, "owner");
  await db.pool.query("INSERT INTO crm_people (item_id) VALUES ($1)", [item.id]);
  await db.pool.query("INSERT INTO crm_emails (person_item_id, email) VALUES ($1, $2)", [item.id, email]);
  await db.pool.query("INSERT INTO crm_person_roles (person_item_id, type_id, context_id) VALUES ($1, $2, $3)", [
    item.id,
    typeId,
    contextId,
  ]);
}
const act = (name: Parameters<typeof runAction>[2], input: unknown, actor: Parameters<typeof runAction>[1] = owner) =>
  runAction(db.pool, actor, name, input as never) as Promise<never>;

beforeAll(async () => {
  db = await createTestDatabase("writing_style");
  await db.pool.query(
    `INSERT INTO connectors (id, kind, label, enabled, config) VALUES ('f', 'gmail', 'F', false, '{"address":"alex@example.test"}')`,
  );
  await person("sponsor@example.test", "sponsor", "tigerstorm");
  await person("ami@example.test", "ami", null);
  for (let i = 0; i < 6; i++) {
    await sent(
      "sponsor@example.test",
      "tigerstorm",
      `Bonjour Camille,\nVoici votre dossier numéro ${i}, merci de votre confiance.\nCordialement`,
    );
    await sent("ami@example.test", "perso", `Salut Noa,\nTu viens samedi avec ton frère ?\nÀ bientôt`);
  }
  await sent("ami@example.test", "perso", "Brouillon jamais parti, bonsoir", { folder: "drafts" });
  await sent("ami@example.test", "perso", "Bonsoir, je te transfère ceci pour information.", { subject: "Fwd: Sujet" });
});
afterAll(async () => {
  await db?.drop();
});

it("compte par projet et relation, puis relève chacun dans ses seuls mails, sans rien garder de leur texte", async () => {
  expect(await styleScopes(db.pool)).toEqual(
    expect.arrayContaining([
      { contextId: "tigerstorm", relation: "pro", mails: 6 },
      { contextId: null, relation: "proches", mails: 6 },
    ]),
  );
  await expect(act("writing.style.learn", { contextId: "tigerstorm", relation: "pro" })).rejects.toThrow();
  expect(await listStyles(db.pool)).toEqual([]);
  await act("writing.style.learn", { contextId: "tigerstorm", relation: "pro", consent: true });
  await act("writing.style.learn", { contextId: null, relation: "proches", consent: true });
  await expect(act("writing.style.learn", { contextId: "tigerstorm", relation: "proches", consent: true })).rejects.toThrow(
    /Trop peu de mails/,
  );
  await expect(act("writing.style.learn", { contextId: "perso", relation: "proches", consent: true })).rejects.toThrow(/projet existant/);
  const [free, club] = await listStyles(db.pool);
  expect(free!.traits).toMatchObject({ greeting: "salut", register: "tu", closing: "a-bientot" });
  expect(club!.traits).toMatchObject({ greeting: "bonjour", register: "vous", closing: "cordialement" });
  const stored = await db.pool.query(
    "SELECT learned::text AS t FROM writing_styles UNION ALL SELECT payload::text FROM events WHERE type LIKE 'writing.%'",
  );
  expect(JSON.stringify(stored.rows)).not.toMatch(/Noa|Camille|dossier|tigerstorm/);
});

it("propose le profil du même projet et de la même relation ; mêlés ou inconnus, Alex choisit", async () => {
  const styles = await listStyles(db.pool);
  const club = styles.find((s) => s.contextId === "tigerstorm")!;
  const pick = (contextId: string | null, addresses: string[]) => stylesFor(db.pool, { contextId, addresses });
  expect((await pick("tigerstorm", ["Sponsor@example.test"])).suggested).toBe(club.id);
  expect((await pick("tigerstorm", ["sponsor@example.test", "ami@example.test"])).suggested).toBeNull();
  expect((await pick("tigerstorm", [])).suggested).toBeNull();
  // Jamais le profil d'un autre projet.
  expect((await pick("tigerstorm", ["ami@example.test"])).styles.map((s) => s.id)).toEqual([club.id]);
  expect((await pick("pret", ["sponsor@example.test"])).styles).toEqual([]);
});

it("corriger, suspendre, reprendre, réinitialiser, effacer ; fermé aux agents", async () => {
  const club = (await listStyles(db.pool)).find((s) => s.contextId === "tigerstorm")!;
  await act("writing.style.update", { id: club.id, traits: { ...club.traits, closing: "bien-a-vous" } });
  const read = async () => (await listStyles(db.pool)).find((s) => s.id === club.id);
  expect(await read()).toMatchObject({ traits: { closing: "bien-a-vous" }, corrected: ["closing"] });
  await act("writing.style.update", { id: club.id, suspended: true });
  expect((await stylesFor(db.pool, { contextId: "tigerstorm", addresses: ["sponsor@example.test"] })).styles).toEqual([]);
  await expect(activeStyle(db.pool, club.id)).rejects.toMatchObject({ code: "NOT_FOUND" });
  await act("writing.style.update", { id: club.id, suspended: false });
  expect((await activeStyle(db.pool, club.id)).closing).toBe("bien-a-vous");
  await act("writing.style.learn", { contextId: "tigerstorm", relation: "pro", consent: true });
  expect(await read()).toMatchObject({ traits: { closing: "cordialement" }, corrected: [] });
  await expect(act("writing.style.delete", { id: club.id }, { kind: "agent", agentId: "assistant" })).rejects.toThrow();
  await act("writing.style.delete", { id: club.id });
  expect(await read()).toBeUndefined();
});
