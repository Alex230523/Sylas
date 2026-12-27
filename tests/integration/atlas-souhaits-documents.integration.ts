import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runAction } from "@/actions/run";
import { storeInVault } from "@/domains/documents/documents";
import { mergePreview } from "@/domains/travel/place-merge";
import { MAX_WISH_DOCUMENTS, wishDocumentCandidates, wishDocuments } from "@/domains/travel/wish-extras";
import { generateKey, parseKeyring } from "@/lib/crypto/field-encryption";
import { archiveItem } from "@/lib/items/items";
import { setModuleEnabled } from "@/lib/modules/settings";
import { createTestDatabase, type TestDatabase } from "../support/database";

/**
 * Documents d'un souhait, contre une vraie base : un lien vers une fiche du module Documents, jamais un document
 * de santé, jamais le fichier ni un titre chiffré. Lieux et documents fictifs ; « aujourd'hui » est fixé.
 */
let db: TestDatabase;
const TODAY = "2026-12-26";
const owner = { kind: "owner" } as const;
const keyring = parseKeyring(`test:${generateKey()}`);
const pdf = (text: string) => Buffer.from(`%PDF-1.7\n${text}\n%%EOF\n`);
const run = <N extends Parameters<typeof runAction>[2]>(name: N, input: unknown) => runAction(db.pool, owner, name, input as never);
const wish = async (name: string) => (await run("travel.wish.create", { name })).id as string;
const store = (title: string, category: string, expiresOn?: string) =>
  storeInVault(db.pool, keyring, { title, category: category as "autre", expiresOn }, { name: "piece.pdf", bytes: pdf(title) }, "owner");
const link = (id: string, documentId: string) => run("travel.wish.document.add", { id, document: { documentId } });
let passport = "";
let insurance = "";
let health = "";

beforeAll(async () => {
  db = await createTestDatabase("atlas_souhaits_documents");
  passport = await store("Passeport fictif", "identite", "2027-05-31");
  insurance = await store("Assurance voyage fictive", "contrat", "2026-06-30");
  health = await store("Carnet de vaccination fictif", "sante");
});
afterAll(async () => {
  await db?.drop();
});

describe("documents d'un souhait", () => {
  let place = "";

  it("de quoi choisir : tous les documents sauf ceux de santé", async () => {
    place = await wish("Rive Fictive");
    const titles = (await wishDocumentCandidates(db.pool, place)).map((d) => d.title);
    expect(titles.sort()).toEqual(["Assurance voyage fictive", "Passeport fictif"]);
    expect(JSON.stringify(await wishDocumentCandidates(db.pool, place))).not.toMatch(/vaccination|médical/i);
  });

  it("relie des documents : titre, catégorie, date d'expiration, et si elle est passée", async () => {
    await link(place, passport);
    await link(place, insurance);
    expect(await wishDocuments(db.pool, place, TODAY)).toEqual([
      {
        id: insurance,
        title: "Assurance voyage fictive",
        category: "contrat",
        categoryLabel: "Contrat",
        expiresOn: "2026-06-30",
        expired: true,
      },
      {
        id: passport,
        title: "Passeport fictif",
        category: "identite",
        categoryLabel: "Papiers d'identité",
        expiresOn: "2027-05-31",
        expired: false,
      },
    ]);
    // Un document relié n'est plus proposé.
    expect(await wishDocumentCandidates(db.pool, place)).toEqual([]);
  });

  it("refuse un document de santé, un doublon, un document inconnu ou retiré, un lieu qui n'est pas un souhait", async () => {
    await expect(link(place, health)).rejects.toThrow(/document de santé/);
    await expect(link(place, passport)).rejects.toThrow(/déjà relié/);
    await expect(link(place, "00000000-0000-4000-8000-000000000001")).rejects.toThrow(/introuvable/);
    const gone = await store("Ancien fictif", "autre");
    await archiveItem(db.pool, gone, "owner");
    await expect(link(place, gone)).rejects.toThrow(/introuvable/);
    const plain = (await run("travel.place.create", { name: "Seuil Fictif" })).id as string;
    await expect(link(plain, passport)).rejects.toThrow(/pas dans tes souhaits/);
  });

  it("un document de santé relié par ailleurs à ce lieu n'apparaît pas ici", async () => {
    // Le lien générique entre éléments existe ailleurs dans SYLAS : s'il relie un document de santé, Voyages ne le lit pas.
    const [from, to] = [health, place].sort();
    await db.pool.query(`INSERT INTO item_links (from_item_id, to_item_id, relation, created_by) VALUES ($1, $2, 'related', 'owner')`, [
      from,
      to,
    ]);
    expect((await wishDocuments(db.pool, place, TODAY))!.map((d) => d.title)).toEqual(["Assurance voyage fictive", "Passeport fictif"]);
  });

  it("délier retire le lien, pas le document", async () => {
    await run("travel.wish.document.remove", { id: place, documentId: insurance });
    expect((await wishDocuments(db.pool, place, TODAY))!.map((d) => d.id)).toEqual([passport]);
    expect((await db.pool.query(`SELECT 1 FROM items WHERE id = $1 AND archived_at IS NULL`, [insurance])).rowCount).toBe(1);
    await expect(run("travel.wish.document.remove", { id: place, documentId: insurance })).rejects.toThrow(/introuvable/);
  });

  it("module Documents éteint : rien n'est lu, rien ne se relie", async () => {
    await setModuleEnabled(db.pool, "documents", false, "owner");
    expect(await wishDocuments(db.pool, place, TODAY)).toBeNull();
    expect(await wishDocumentCandidates(db.pool, place)).toEqual([]);
    await expect(link(place, insurance)).rejects.toThrow(/Documents est éteint/);
    await setModuleEnabled(db.pool, "documents", true, "owner");
  });

  it("pas plus de vingt documents par souhait", async () => {
    const full = await wish("Terrasse Fictive");
    for (let i = 0; i < MAX_WISH_DOCUMENTS; i++) await link(full, await store(`Pièce fictive ${i + 1}`, "autre"));
    await expect(link(full, insurance)).rejects.toThrow(/20 documents/);
  });

  it("fusion de deux fiches : les documents de la fiche absorbée suivent, sans doublon, et l'aperçu les compte", async () => {
    const keep = await wish("Val Fictif");
    const other = await wish("Val Fictif");
    await link(keep, passport);
    await link(other, passport);
    await link(other, insurance);
    expect(await mergePreview(db.pool, keep, other)).toMatchObject({ documents: 1 });
    await run("travel.place.merge", { id: keep, merge: { otherId: other } });
    expect((await wishDocuments(db.pool, keep, TODAY))!.map((d) => d.title)).toEqual(["Assurance voyage fictive", "Passeport fictif"]);
    expect(await wishDocuments(db.pool, other, TODAY)).toEqual([]);
  });
});
