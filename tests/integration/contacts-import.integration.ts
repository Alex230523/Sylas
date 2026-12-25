import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { listEvents } from "@/lib/events/events";
import { exportPeople } from "@/domains/crm/export";
import { importContacts, listImports, previewImport, undoImport } from "@/domains/crm/import";
import { createPerson, getPerson, listPeople, updatePerson } from "@/domains/crm/people";
import { createTestDatabase, type TestDatabase } from "../support/database";

/** Étape 16D : aperçu, doublons, import ligne par ligne, annulation. Vraie base, fichiers fictifs. */
let db: TestDatabase;
const owner = "owner" as const;
const ids: Record<string, string> = {};
const HEADER = "Prénom;Nom;Société;Mail;GSM;Notes";
const file = (...lines: string[]) => Buffer.from([HEADER, ...lines].join("\n"));
const names = async () => (await listPeople(db.pool, {})).map((p) => p.displayName).sort();

beforeAll(async () => {
  db = await createTestDatabase("contacts_import");
  const add = async (key: string, input: Parameters<typeof createPerson>[1]) =>
    (ids[key] = (await createPerson(db.pool, { ...input, inICloud: false }, owner)).id);
  await add("lea", { givenName: "Léa", familyName: "Témoin", emails: [{ label: null, value: "lea@example.test" }], notes: "à garder" });
  await add("sam", { givenName: "Sam", familyName: "Foyer", phones: [{ label: null, value: "02 123 45 67" }] });
});
afterAll(async () => {
  await db?.drop();
});

const bytes = file(
  "Lea;Temoin;Atelier fictif;LEA@example.test;0470 12 34 56;autre note",
  "Ines;Foyer;;;02 123 45 67;",
  "Zoé;Nouvelle;Club fictif;zoe@example.test;;",
  "Zoé;Nouvelle;;zoe@example.test;;",
  ";;;;0470 99 99 99;",
  "Max;Essai;;pas-une-adresse;;",
);

describe("Importer des contacts", () => {
  it("l'aperçu dit tout et n'écrit rien", async () => {
    const before = await db.pool.query(`SELECT count(*)::int AS n FROM events`);
    const preview = await previewImport(db.pool, { bytes });
    expect(preview.columns.map((c) => c.field)).toEqual(["givenName", "familyName", "organization", "email", "phone", "notes"]);
    expect(preview.rows.map((r) => [r.line, r.status])).toEqual([
      [2, "doublon"],
      [3, "verifier"],
      [4, "nouveau"],
      [5, "repete"],
      [6, "vide"],
      [7, "nouveau"],
    ]);
    expect(preview.rows[0]!.match).toEqual({
      id: ids.lea,
      name: "Léa Témoin",
      reason: "même adresse mail, même nom",
      added: ["organisation", "0470 12 34 56"],
      kept: ["notes"],
      icloud: false,
      editable: true,
    });
    expect(preview.rows[1]!.match).toMatchObject({ id: ids.sam, reason: "numéro partagé, noms différents" });
    expect(preview.rows[3]!.sameAs).toBe(4);
    expect(preview.rows[5]!.problems).toEqual(["adresse mail illisible : pas-une-adresse"]);
    expect(preview.icloud).toBe(false);
    expect((await db.pool.query(`SELECT count(*)::int AS n FROM events`)).rows[0].n).toBe(before.rows[0].n);
    expect(await names()).toEqual(["Léa Témoin", "Sam Foyer"]);
  });

  it("applique les choix, sans rien remplacer ; un second envoi ne crée pas de doublon", async () => {
    const { digest } = await previewImport(db.pool, { bytes });
    await expect(importContacts(db.pool, { bytes, digest: "0".repeat(32), choices: "mscssc" }, owner)).rejects.toThrow("refais l'aperçu");
    await expect(importContacts(db.pool, { bytes, digest, choices: "mscss" }, owner)).rejects.toThrow("refais l'aperçu");
    await expect(importContacts(db.pool, { bytes, digest, choices: "ssssss" }, owner)).rejects.toThrow("Aucun contact choisi");
    await expect(importContacts(db.pool, { bytes, digest, choices: "sscsss", inICloud: true }, owner)).rejects.toThrow(
      "Aucun carnet iCloud",
    );
    const result = await importContacts(db.pool, { bytes, digest, choices: "mscscc", tag: "Essai" }, owner);
    // La ligne 6, sans nom, n'est jamais créée même si on la demande.
    expect(result).toMatchObject({ created: 2, completed: 1, skipped: 3, appeared: 0 });
    expect(await getPerson(db.pool, ids.lea!)).toMatchObject({
      givenName: "Léa",
      organization: "Atelier fictif",
      phones: [{ label: "mobile", value: "0470 12 34 56" }],
      notes: "à garder",
      tags: [],
    });
    const zoe = (await listPeople(db.pool, {})).find((p) => p.givenName === "Zoé")!;
    expect(zoe).toMatchObject({ organization: "Club fictif", tags: ["essai"], source: "local" });
    expect((await db.pool.query(`SELECT count(*)::int AS n FROM crm_contact_outbox`)).rows[0].n).toBe(0);

    const again = await importContacts(db.pool, { bytes, digest, choices: "mscscc" }, owner);
    expect(again).toMatchObject({ created: 0, completed: 0, appeared: 2 });
    expect(await names()).toEqual(["Léa Témoin", "Max Essai", "Sam Foyer", "Zoé Nouvelle"]);
    const events = await listEvents(db.pool, { type: "crm.contacts_imported" });
    expect(JSON.stringify(events.map((e) => e.payload))).not.toMatch(/Zo|example/);
    expect(events.map((e) => e.payload)).toContainEqual({ format: "csv", created: 2, completed: 1, skipped: 3 });
  });

  it("« créer quand même » respecte le choix d'Alex", async () => {
    const twin = file("Sam;Foyer;;;02 123 45 67;");
    const preview = await previewImport(db.pool, { bytes: twin });
    expect(preview.rows[0]!.status).toBe("doublon");
    const forced = await importContacts(db.pool, { bytes: twin, digest: preview.digest, choices: "f" }, owner);
    expect(forced.created).toBe(1);
    expect((await undoImport(db.pool, { id: forced.importId }, owner)).removed).toBe(1);
  });

  it("annuler retire ce qui est resté intact, garde ce qu'Alex a touché, et ne se fait qu'une fois", async () => {
    const zoe = (await listPeople(db.pool, {})).find((p) => p.givenName === "Zoé")!;
    await updatePerson(db.pool, zoe.id, { jobTitle: "Trésorière" }, owner);
    const past = (await listImports(db.pool, 10)).find((m) => m.created === 2)!;
    expect(past).toMatchObject({ format: "csv", completed: 1, removable: 1, undone: false });
    expect(await undoImport(db.pool, { id: past.id }, owner)).toEqual({ removed: 1, kept: 1 });
    expect(await names()).toEqual(["Léa Témoin", "Sam Foyer", "Zoé Nouvelle"]);
    expect((await getPerson(db.pool, ids.lea!))!.organization).toBe("Atelier fictif");
    await expect(undoImport(db.pool, { id: past.id }, owner)).rejects.toThrow("déjà annulé");
  });

  it("les exports de SYLAS se relisent : mêmes personnes, rien à ajouter", async () => {
    for (const format of ["csv", "xlsx", "vcf"] as const) {
      const exported = await exportPeople(db.pool, { format, scope: "all" }, owner);
      const preview = await previewImport(db.pool, { bytes: exported.body });
      expect([preview.format, preview.rows.length]).toEqual([format, 3]);
      expect(preview.rows.map((r) => r.match?.added)).toEqual([[], [], []]);
    }
  });

  it("vers iCloud seulement sur demande, et « Annuler » n'y touche pas", async () => {
    await db.pool.query(
      `INSERT INTO connectors (id, kind, label, enabled, config) VALUES ('carnet-i', 'icloud-carddav', 'Carnet', true, '{}')`,
    );
    await db.pool.query(
      `INSERT INTO crm_address_books (connector_id, remote_url, display_name, is_default) VALUES ('carnet-i', 'https://carnet.example.test/i/', 'Carnet', true)`,
    );
    const outbox = async () => (await db.pool.query(`SELECT operation FROM crm_contact_outbox ORDER BY id`)).rows.map((r) => r.operation);
    const send = async (line: string, choice: string, inICloud: boolean) => {
      const source = file(line);
      const preview = await previewImport(db.pool, { bytes: source });
      expect(preview.icloud).toBe(true);
      return {
        preview,
        result: await importContacts(db.pool, { bytes: source, digest: preview.digest, choices: choice, inICloud }, owner),
      };
    };
    await send("Rita;Locale;;rita@example.test;;", "c", false);
    expect(await outbox()).toEqual([]);
    const { result } = await send("Nina;Nuage;;nina@example.test;;", "c", true);
    expect(await outbox()).toEqual(["create"]);
    expect(await undoImport(db.pool, { id: result.importId }, owner)).toEqual({ removed: 0, kept: 1 });
    expect(await outbox()).toEqual(["create"]);
    // Compléter une fiche d'iCloud l'envoie aussi : l'aperçu le dit avant.
    const { preview } = await send("Nina;Nuage;Atelier;nina@example.test;;", "m", false);
    expect(preview.rows[0]!.match).toMatchObject({ icloud: true, editable: true, added: ["organisation"] });
  });

  it("une colonne corrigée change la lecture ; deux mille lignes passent dans un temps raisonnable", async () => {
    const odd = Buffer.from("Qui;Où joindre\nAda Fictive;ada@example.test");
    expect((await previewImport(db.pool, { bytes: odd })).columns.map((c) => c.field)).toEqual([null, "email"]);
    expect((await previewImport(db.pool, { bytes: odd, mapping: ["fullName", "email"] })).rows[0]!.name).toBe("Ada Fictive");

    const many = Buffer.from(
      "Prénom;Nom;Mail\n" + Array.from({ length: 2000 }, (_, i) => `P${i};Fictif${i * 7919};p${i}@example.test`).join("\n"),
    );
    const preview = await previewImport(db.pool, { bytes: many });
    const choices = preview.rows.map((r) => (r.status === "nouveau" ? "c" : "f")).join("");
    const started = performance.now();
    const result = await importContacts(db.pool, { bytes: many, digest: preview.digest, choices }, owner);
    expect(result.created).toBe(2000);
    expect(performance.now() - started).toBeLessThan(60_000);
    if (process.env.SYLAS_TIMINGS) console.info(`2000 contacts : ${Math.round(performance.now() - started)} ms`);
    expect((await undoImport(db.pool, { id: result.importId }, owner)).removed).toBe(2000);
  }, 120_000);
});
