import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { runAction } from "@/actions/run";
import { listPersonLinks } from "@/domains/crm/identities";
import { mergePeople, undoMerge } from "@/domains/crm/merge";
import { createPerson } from "@/domains/crm/people";
import { listFacts } from "@/domains/crm/person-facts";
import { readOperations } from "@/domains/crm/person-operations";
import { parseKeyring } from "@/lib/crypto/field-encryption";
import { createItem } from "@/lib/items/items";
import { listLinks } from "@/lib/items/links";
import { localDate } from "@/lib/time";
import { createTestDatabase, type TestDatabase } from "../support/database";

/** Étape 14C, contre une vraie base : opérations de Finances d'une personne, proches reliés. Données et IBAN fictifs. */
let db: TestDatabase;
const keys = parseKeyring(`1:${Buffer.alloc(32, 7).toString("base64")}`);
const act = (name: Parameters<typeof runAction>[2], input: unknown, actor: Parameters<typeof runAction>[1] = { kind: "owner" }) =>
  runAction(db.pool, actor, name, input as never, {}, { keyring: () => keys }) as Promise<never>;
const person = async (givenName: string, familyName: string) =>
  (await createPerson(db.pool, { givenName, familyName, inICloud: false }, "owner")).id;
let n = 0;
async function operation(o: { payee: string; imported?: string; notes?: string; cents: number; transfer?: boolean; on?: string }) {
  const item = await createItem(
    db.pool,
    { kind: "transaction", title: o.payee, source: "actual-o", externalId: `t${++n}` },
    "connector:actual-o",
  );
  await db.pool.query(
    `INSERT INTO finance_transactions (item_id, connector_id, remote_id, account_remote_id, booked_on, amount_cents, payee, imported_payee, notes, transfer, fingerprint)
     VALUES ($1, 'actual-o', $2, 'compte', $3, $4, $5, $6, $7, $8, 'x')`,
    [item.id, `t${n}`, o.on ?? localDate(), o.cents, o.payee, o.imported ?? null, o.notes ?? null, o.transfer ?? false],
  );
  return item.id;
}
const ledger = async () =>
  JSON.stringify((await db.pool.query("SELECT to_jsonb(t) AS t FROM finance_transactions t ORDER BY item_id")).rows);

beforeAll(async () => {
  db = await createTestDatabase("contacts_operations");
  await db.pool.query("INSERT INTO connectors (id, kind, label, enabled) VALUES ('actual-o', 'actual-budget', 'Budget fictif', true)");
});
afterAll(async () => {
  await db?.drop();
});

describe("Opérations de Finances", () => {
  beforeEach(async () => {
    await db.pool.query("DELETE FROM items WHERE kind = 'transaction'");
  });

  it("propose avec sa raison, relie, dissocie et écarte ; Finances ne bouge pas", async () => {
    const lou = await person("Lou", "Fictive");
    await act("crm.private.bank", { personId: lou, holder: "Lou Fictive", iban: "BE68539007547034" });
    const exact = await operation({ payee: "Virement", imported: "BE68 5390 0754 7034", cents: 2500 });
    const byName = await operation({ payee: "FICTIVE LOU", cents: -4000 });
    await operation({ payee: "Boulangerie", cents: -300 });
    await operation({ payee: "Épargne", imported: "BE68539007547034", cents: -100, transfer: true });
    await operation({ payee: "Lou Fictive", cents: -100, on: "2020-01-01" });
    const before = await ledger();
    const read = () => readOperations(db.pool, keys, lou);

    let state = await read();
    expect(state.suggested.map((s) => [s.id, s.reason, s.others])).toEqual([
      [exact, "iban", []],
      [byName, "name", []],
    ]);
    expect(JSON.stringify(state)).not.toContain("7034");
    expect(state.linkedTotal).toBe(0);

    await act("crm.private.operations", { personId: lou, transactionIds: [exact, byName], decision: "link" });
    state = await read();
    expect(state).toMatchObject({ linkedTotal: 2, receivedCents: 2500, paidCents: -4000, suggestedTotal: 0 });
    // Le même lien se voit depuis l'opération : une seule donnée.
    expect((await listLinks(db.pool, exact)).map((l) => [l.label, l.item.id])).toEqual([["Concerne", lou]]);

    await act("crm.private.operations", { personId: lou, transactionIds: [byName], decision: "unlink" });
    expect((await read()).suggested.map((s) => s.id)).toEqual([byName]);
    await act("crm.private.operations", { personId: lou, transactionIds: [byName], decision: "refuse" });
    expect((await read()).suggestedTotal).toBe(0);
    expect(await ledger()).toBe(before);

    const traces = await db.pool.query("SELECT details::text AS t FROM audit_log WHERE action = 'crm.private_changed'");
    expect(JSON.stringify(traces.rows)).not.toMatch(/7034|2500|4000/);
  });

  it("un compte commun ou un homonyme est signalé ; une opération déjà reliée à une autre personne aussi", async () => {
    const [a, b, twin] = [await person("Ada", "Commune"), await person("Bob", "Commun"), await person("Commune", "Ada")];
    for (const personId of [a, b]) await act("crm.private.bank", { personId, holder: "Foyer", iban: "FR1420041010050500013M02606" });
    const shared = await operation({ payee: "Foyer", imported: "FR14 2004 1010 0505 0001 3M02 606", cents: 100 });
    const named = await operation({ payee: "Ada Commune", cents: 200 });
    const state = await readOperations(db.pool, keys, a);
    expect(state.suggested.map((s) => [s.id, s.others])).toEqual([
      [shared, ["Bob Commun"]],
      [named, ["Commune Ada"]],
    ]);
    await act("crm.private.operations", { personId: twin, transactionIds: [named], decision: "link" });
    expect((await readOperations(db.pool, keys, a)).suggested.at(-1)!.others).toEqual(["Commune Ada"]);
  });

  it("fermé aux agents, à une opération inconnue et quand Finances est éteint", async () => {
    const lou = await person("Refus", "Fictif");
    const id = await operation({ payee: "X", cents: 1 });
    const input = { personId: lou, transactionIds: [id], decision: "link" };
    await expect(act("crm.private.operations", input, { kind: "agent", agentId: "assistant" })).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    await expect(act("crm.private.operations", { ...input, transactionIds: [lou] })).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(act("crm.private.operations", { ...input, decision: "unlink" })).rejects.toMatchObject({ code: "NOT_FOUND" });
    await db.pool.query(
      "INSERT INTO module_settings (module_id, enabled) VALUES ('finances', false) ON CONFLICT (module_id) DO UPDATE SET enabled = false",
    );
    await expect(readOperations(db.pool, keys, lou)).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(act("crm.private.operations", input)).rejects.toMatchObject({ code: "NOT_FOUND" });
    await db.pool.query("DELETE FROM module_settings WHERE module_id = 'finances'");
  });
});

describe("Proches reliés", () => {
  it("un proche mène à sa fiche ; le lien déclaré ne se double pas ; un autre champ ne relie personne", async () => {
    const [lou, sam] = [await person("Lou", "Proche"), await person("Sam", "Proche")];
    const save = (input: object) => act("crm.fact.save", { personId: lou, ...input }) as Promise<{ id: string }>;
    const { id } = await save({ field: "partner", value: "Sam", linkedPersonId: sam, declareRelation: true });
    expect((await listFacts(db.pool, lou))[0]).toMatchObject({ value: "Sam", linked: { id: sam, name: "Sam Proche" } });
    await save({ id, field: "partner", value: "Sam P.", linkedPersonId: sam, declareRelation: true });
    expect((await listPersonLinks(db.pool, lou)).map((l) => [l.role, l.other.id])).toEqual([["Partenaire", sam]]);

    await save({ field: "child", value: "Alix", linkedPersonId: await person("Alix", "Proche"), declareRelation: true });
    expect((await listPersonLinks(db.pool, lou)).map((l) => l.role).sort()).toEqual(["Enfant", "Partenaire"]);
    await save({ field: "hobby", value: "Escalade", linkedPersonId: sam });
    expect((await listFacts(db.pool, lou)).find((f) => f.field === "hobby")!.linked).toBeNull();
    await expect(save({ field: "met_through", value: "Moi", linkedPersonId: lou })).rejects.toMatchObject({ code: "INVALID_INPUT" });

    // Retirer le rapprochement garde le nom ; une fiche archivée n'est plus un lien.
    await save({ id, field: "partner", value: "Sam" });
    expect((await listFacts(db.pool, lou))[0]!.linked).toBeNull();
    await save({ id, field: "partner", value: "Sam", linkedPersonId: sam });
    await db.pool.query("UPDATE items SET archived_at = now() WHERE id = $1", [sam]);
    expect((await listFacts(db.pool, lou))[0]).toMatchObject({ value: "Sam", linked: null });
  });

  it("une fusion emporte le rapprochement, l'opération reliée et l'opération écartée ; l'annuler les rend", async () => {
    const [lou, keep, drop] = [await person("Lou", "Fusion"), await person("Gardée", "Fusion"), await person("Fondue", "Fusion")];
    await act("crm.fact.save", { personId: lou, field: "partner", value: "Elle", linkedPersonId: drop });
    const [linked, refused] = [
      await operation({ payee: "Gardée Fusion", cents: 5 }),
      await operation({ payee: "Gardée Fusion", cents: 6 }),
    ];
    await act("crm.private.operations", { personId: drop, transactionIds: [linked], decision: "link" });
    await act("crm.private.operations", { personId: drop, transactionIds: [refused], decision: "refuse" });
    const merged = await mergePeople(db.pool, { keepId: keep, dropId: drop } as never, "owner");
    expect((await listFacts(db.pool, lou))[0]!.linked!.id).toBe(keep);
    expect(await readOperations(db.pool, keys, keep)).toMatchObject({ linkedTotal: 1, suggestedTotal: 0 });
    await undoMerge(db.pool, merged.mergeId, "owner");
    expect((await listFacts(db.pool, lou))[0]!.linked!.id).toBe(drop);
    expect(await readOperations(db.pool, keys, keep)).toMatchObject({ linkedTotal: 0, suggestedTotal: 2 });
  });
});
