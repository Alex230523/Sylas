import { cp, mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { generateKey, parseKeyring } from "@/lib/crypto/field-encryption";
import { createPool } from "@/lib/db";
import { migrate } from "@/lib/db/migrations";
import { listNotifications } from "@/lib/notifications/notifications";
import { getAction } from "@/actions/registry";
import { createPerson, deletePerson, updatePerson } from "@/domains/crm/people";
import { mergePeople, personHistory, undoMerge } from "@/domains/crm/merge";
import { getHealthProfile, saveHealthProfile } from "@/domains/health/dossier";
import {
  addEmergencyContact,
  choosablePeople,
  deleteEmergencyContact,
  emergencySuggestions,
  listEmergencyContacts,
  reorderEmergencyContacts,
  updateEmergencyContact,
} from "@/domains/health/emergency";
import { HEALTH_CONTEXT, seal } from "@/domains/health/secure";
import { createScratchDatabase, createTestDatabase, MIGRATIONS_DIR, type TestDatabase } from "../support/database";

/**
 * Plan unique 36 : contacts d'urgence reliés aux fiches du CRM. Données FICTIVES (example.test).
 * La relation reste dans la Santé : rien en clair en base, ni dans le journal, ni côté CRM.
 */
let db: TestDatabase;
const keyring = parseKeyring(`test:${generateKey()}`);
const NEW_MIGRATION = "202612201120_sante_contacts_urgence.sql";

const person = async (givenName: string, familyName: string, phones: string[] = []) =>
  (
    await createPerson(
      db.pool,
      { inICloud: false, givenName, familyName, phones: phones.map((value) => ({ label: "mobile", value })) },
      "owner",
    )
  ).id;
const list = () => listEmergencyContacts(db.pool, keyring);
const clear = () => db.pool.query(`DELETE FROM health_emergency_contacts`);

beforeAll(async () => {
  db = await createTestDatabase("sante_urgence");
});

afterAll(async () => {
  await db?.drop();
});

describe("migration sans perte", () => {
  it("une base d'avant (texte libre déjà saisi) garde sa fiche entière ; la nouvelle table arrive vide", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "sylas-migrations-36-"));
    const scratches: { drop(): Promise<void> }[] = [];
    try {
      for (const name of await readdir(MIGRATIONS_DIR))
        if (name !== NEW_MIGRATION) await cp(path.join(MIGRATIONS_DIR, name), path.join(dir, name));
      const scratch = await createScratchDatabase("avant_36", dir);
      scratches.push(scratch);
      const client = new pg.Client({ connectionString: scratch.url });
      await client.connect();
      try {
        const profile = {
          bloodType: "O+",
          allergies: "Pollen fictif",
          emergencyContacts: "Maman fictive : 0470 12 34 56",
          organDonor: "yes",
        };
        await client.query(`INSERT INTO health_profile (id, data_enc) VALUES (true, $1)`, [
          seal(keyring, JSON.stringify(profile), HEALTH_CONTEXT.profile),
        ]);
        const before = (await client.query(`SELECT data_enc, updated_at FROM health_profile`)).rows[0];
        expect((await client.query(`SELECT to_regclass('health_emergency_contacts') AS t`)).rows[0].t).toBeNull();

        expect(await migrate(client, MIGRATIONS_DIR)).toEqual([NEW_MIGRATION]);
        expect((await client.query(`SELECT data_enc, updated_at FROM health_profile`)).rows[0]).toEqual(before);
        const scratchPool = createPool({ connectionString: scratch.url, applicationName: "sylas-tests-36" });
        const read = await getHealthProfile(scratchPool, keyring).finally(() => scratchPool.end());
        expect(read).toMatchObject({ bloodType: "O+", allergies: "Pollen fictif", emergencyContacts: "Maman fictive : 0470 12 34 56" });
        expect((await client.query(`SELECT count(*)::int AS n FROM health_emergency_contacts`)).rows[0].n).toBe(0);
        expect(await migrate(client, MIGRATIONS_DIR)).toEqual([]);
      } finally {
        await client.end();
      }
    } finally {
      for (const s of scratches) await s.drop();
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe("contacts d'urgence", () => {
  it("plusieurs fiches ordonnées, numéro préféré et lien facultatif ; rien en clair ; le texte libre reste", async () => {
    await saveHealthProfile(db.pool, keyring, { emergencyContacts: "Lina Témoin : 0471 11 22 33", allergies: "Pollen fictif" }, "owner");
    const lina = await person("Lina", "Témoin", ["0471 11 22 33", "+32 2 555 44 33"]);
    const omar = await person("Omar", "Repère", ["0472 99 88 77"]);
    const first = await addEmergencyContact(db.pool, keyring, { personId: lina, phone: "+32 2 555 44 33", relation: "sibling" }, "owner");
    await addEmergencyContact(db.pool, keyring, { personId: omar }, "owner");

    const contacts = await list();
    expect(contacts.map((c) => [c.position, c.name, c.relationLabel, c.phone, c.phoneSource, c.state])).toEqual([
      [1, "Lina Témoin", "frère ou sœur", "+32 2 555 44 33", "chosen", "active"],
      [2, "Omar Repère", null, "0472 99 88 77", "first", "active"],
    ]);
    expect(contacts[0]!.id).toBe(first);

    // Rien qui nomme la fiche, le numéro ou le lien : ni dans la table, ni dans le journal, ni dans l'audit.
    const dump = JSON.stringify([
      (await db.pool.query(`SELECT * FROM health_emergency_contacts`)).rows,
      (await db.pool.query(`SELECT payload FROM events WHERE type = 'health.record_changed'`)).rows,
      (await db.pool.query(`SELECT * FROM audit_log WHERE action LIKE 'health.%'`)).rows,
    ]);
    for (const secret of [lina, omar, "Lina", "Omar", "555 44 33", "sibling", "frère"]) expect(dump).not.toContain(secret);
    expect(dump).toContain("emergency_contacts");

    // Le texte libre n'a pas bougé ; enregistrer la fiche ne touche pas aux contacts reliés.
    expect((await getHealthProfile(db.pool, keyring)).emergencyContacts).toBe("Lina Témoin : 0471 11 22 33");
    await saveHealthProfile(db.pool, keyring, { emergencyContacts: "Lina Témoin : 0471 11 22 33", bloodType: "A+" }, "owner");
    expect(await list()).toHaveLength(2);

    // Association manuelle proposée : Lina est déjà reliée, donc plus proposée.
    const people = await choosablePeople(db.pool);
    expect(emergencySuggestions("Lina Témoin : 0471 11 22 33", people, await list())).toEqual([]);
    expect(emergencySuggestions("Omar Repère", people, [])).toEqual([
      { personId: omar, name: "Omar Repère", phone: "0472 99 88 77", reason: "name" },
    ]);
    await clear();
  });

  it("refus : fiche inconnue, retirée ou fondue, déjà présente, numéro absent de la fiche, plus de dix", async () => {
    const ana = await person("Ana", "Refus", ["0473 00 11 22"]);
    await expect(addEmergencyContact(db.pool, keyring, { personId: crypto.randomUUID() }, "owner")).rejects.toThrow(
      /pas \(ou plus\) dans tes contacts/,
    );
    await expect(addEmergencyContact(db.pool, keyring, { personId: ana, phone: "0499 99 99 99" }, "owner")).rejects.toThrow(
      /n'est pas sur sa fiche/,
    );
    await addEmergencyContact(db.pool, keyring, { personId: ana }, "owner");
    await expect(addEmergencyContact(db.pool, keyring, { personId: ana }, "owner")).rejects.toThrow(/déjà dans tes contacts d'urgence/);

    const gone = await person("Gaston", "Parti");
    await deletePerson(db.pool, gone, "owner");
    await expect(addEmergencyContact(db.pool, keyring, { personId: gone }, "owner")).rejects.toThrow(/pas \(ou plus\)/);

    const keep = await person("Rémi", "Garde");
    const drop = await person("Remi", "Garde");
    await mergePeople(db.pool, { keepId: keep, dropId: drop }, "owner");
    await expect(addEmergencyContact(db.pool, keyring, { personId: drop }, "owner")).rejects.toThrow(/pas \(ou plus\)/);

    for (let i = 0; i < 9; i++) await addEmergencyContact(db.pool, keyring, { personId: await person("Dix", `Numéro ${i}`) }, "owner");
    await expect(addEmergencyContact(db.pool, keyring, { personId: keep }, "owner")).rejects.toThrow(/10 contacts d'urgence au plus/);
    expect((await list()).map((c) => c.position)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    await clear();
  });

  it("la fiche change dans Contacts : nouveau nom, numéro choisi disparu, plus aucun numéro", async () => {
    const id = await person("Paul", "Change", ["0474 10 20 30", "0474 40 50 60"]);
    await addEmergencyContact(db.pool, keyring, { personId: id, phone: "0474 40 50 60", relation: "friend" }, "owner");
    await updatePerson(db.pool, id, { givenName: "Paulo" }, "owner");
    expect((await list())[0]).toMatchObject({ name: "Paulo Change", phone: "0474 40 50 60", phoneSource: "chosen" });

    await updatePerson(db.pool, id, { phones: [{ label: "mobile", value: "0474 10 20 30" }] }, "owner");
    const replaced = (await list())[0]!;
    expect(replaced).toMatchObject({ phone: "0474 10 20 30", phoneSource: "replaced" });
    expect(replaced.notices.join(" ")).toMatch(/Le numéro choisi \(0474 40 50 60\) n'est plus sur sa fiche/);

    // Changer le lien seul ne bute pas sur le numéro disparu ; choisir le numéro restant efface l'avertissement.
    await updateEmergencyContact(db.pool, keyring, replaced.id, { relation: "neighbour" }, "owner");
    expect((await list())[0]).toMatchObject({ relationLabel: "voisin·e", phoneSource: "replaced" });
    await updateEmergencyContact(db.pool, keyring, replaced.id, { phone: "0474 10 20 30" }, "owner");
    expect((await list())[0]).toMatchObject({ phoneSource: "chosen", notices: [] });

    await updatePerson(db.pool, id, { phones: [] }, "owner");
    expect((await list())[0]).toMatchObject({ phone: "0474 10 20 30", phoneSource: "saved" });
    await clear();

    const none = await person("Nina", "Sansnum");
    await addEmergencyContact(db.pool, keyring, { personId: none }, "owner");
    const empty = (await list())[0]!;
    expect(empty).toMatchObject({ phone: null, phoneSource: "none" });
    expect(empty.notices).toEqual(["Aucun numéro : ajoute-en un sur sa fiche dans Contacts."]);
    await clear();
  });

  it("fusion dans Contacts : le contact suit la fiche gardée ; deux contacts devenus un sont signalés ; l'annulation sépare", async () => {
    const keep = await person("Léon", "Fusion", ["0475 00 00 01"]);
    const drop = await person("Leon", "Fusion", ["0475 00 00 02"]);
    const other = await person("Ève", "Fusion", ["0475 00 00 03"]);
    await addEmergencyContact(db.pool, keyring, { personId: other }, "owner");
    await addEmergencyContact(db.pool, keyring, { personId: drop, phone: "0475 00 00 02", relation: "parent" }, "owner");
    const merged = await mergePeople(db.pool, { keepId: keep, dropId: drop }, "owner");

    const after = (await list())[1]!;
    expect(after).toMatchObject({ personId: keep, name: "Léon Fusion", state: "merged", phone: "0475 00 00 02", phoneSource: "chosen" });
    expect(after.notices[0]).toMatch(/Fiche fusionnée dans Contacts avec « Léon Fusion »/);

    await undoMerge(db.pool, merged.mergeId, "owner");
    expect((await list())[1]).toMatchObject({ personId: drop, name: "Leon Fusion", state: "active", notices: [] });

    // Les deux fiches étaient des contacts d'urgence : après la fusion, la seconde est signalée en double.
    await addEmergencyContact(db.pool, keyring, { personId: keep }, "owner");
    const again = await mergePeople(db.pool, { keepId: keep, dropId: drop }, "owner");
    const twice = await list();
    expect(twice.map((c) => [c.position, c.personId, c.duplicateOf])).toEqual([
      [1, other, null],
      [2, keep, null],
      [3, keep, 2],
    ]);
    await deleteEmergencyContact(db.pool, twice[2]!.id, "owner");
    expect((await list()).map((c) => c.position)).toEqual([1, 2]);

    // Enregistrer après la fusion relie le contact à la fiche gardée : il y reste après une annulation.
    await updateEmergencyContact(db.pool, keyring, twice[1]!.id, { relation: "child" }, "owner");
    await undoMerge(db.pool, again.mergeId, "owner");
    expect((await list())[1]).toMatchObject({ personId: keep, state: "active", relationLabel: "enfant" });
    await clear();
  });

  it("suppression dans Contacts : nom et numéro gardés, puis rattachement à une autre fiche", async () => {
    const id = await person("Iris", "Partie", ["0476 12 12 12"]);
    const contactId = await addEmergencyContact(db.pool, keyring, { personId: id, relation: "partner" }, "owner");
    await deletePerson(db.pool, id, "owner");
    const removed = (await list())[0]!;
    expect(removed).toMatchObject({ personId: null, name: "Iris Partie", phone: "0476 12 12 12", phoneSource: "saved", state: "removed" });
    expect(removed.notices[0]).toMatch(/n'est plus dans tes contacts/);
    await expect(updateEmergencyContact(db.pool, keyring, contactId, { phone: "0400 00 00 00" }, "owner")).rejects.toThrow(
      /choisis d'abord une fiche/,
    );

    const back = await person("Iris", "Revenue", ["0476 34 34 34"]);
    await updateEmergencyContact(db.pool, keyring, contactId, { personId: back }, "owner");
    expect((await list())[0]).toMatchObject({ personId: back, name: "Iris Revenue", phone: "0476 34 34 34", relationLabel: "partenaire" });
    await clear();
  });

  it("ordre d'appel : permuter, refuser une liste périmée ; retirer renumérote", async () => {
    const ids = [];
    for (const name of ["Un", "Deux", "Trois"])
      ids.push(await addEmergencyContact(db.pool, keyring, { personId: await person(name, "Ordre") }, "owner"));
    await reorderEmergencyContacts(db.pool, { ids: [ids[2]!, ids[0]!, ids[1]!] }, "owner");
    expect((await list()).map((c) => c.name)).toEqual(["Trois Ordre", "Un Ordre", "Deux Ordre"]);
    await expect(reorderEmergencyContacts(db.pool, { ids: [ids[0]!, ids[1]!] }, "owner")).rejects.toThrow(/la liste a changé/);
    await deleteEmergencyContact(db.pool, ids[2]!, "owner");
    expect((await list()).map((c) => [c.position, c.name])).toEqual([
      [1, "Un Ordre"],
      [2, "Deux Ordre"],
    ]);
    await expect(deleteEmergencyContact(db.pool, ids[2]!, "owner")).rejects.toThrow();
    await clear();
  });

  it("le CRM n'en voit rien : ni lien, ni historique, ni notification ; actions verrouillées et fermées aux agents", async () => {
    const id = await person("Clara", "Discrète", ["0477 77 77 77"]);
    const notificationsBefore = (await listNotifications(db.pool, { limit: 200 })).length;
    const contactId = await addEmergencyContact(db.pool, keyring, { personId: id, relation: "friend" }, "owner");
    await updateEmergencyContact(db.pool, keyring, contactId, { relation: "family" }, "owner");
    await deleteEmergencyContact(db.pool, contactId, "owner");

    expect((await db.pool.query(`SELECT 1 FROM item_links WHERE from_item_id = $1 OR to_item_id = $1`, [id])).rowCount).toBe(0);
    expect((await personHistory(db.pool, id)).map((e) => e.type)).not.toContain("health.record_changed");
    expect(JSON.stringify((await db.pool.query(`SELECT * FROM events WHERE item_id = $1`, [id])).rows)).not.toMatch(/emergency|urgence/);
    expect(JSON.stringify((await db.pool.query(`SELECT * FROM audit_log WHERE target = $1`, [id])).rows)).toBe("[]");
    expect((await listNotifications(db.pool, { limit: 200 })).length).toBe(notificationsBefore);

    for (const name of [
      "health.emergency_contact.add",
      "health.emergency_contact.update",
      "health.emergency_contact.reorder",
      "health.emergency_contact.delete",
    ] as const) {
      expect(getAction(name)).toMatchObject({ recentAuth: true, agents: "forbidden", module: "sante" });
    }
  });
});
