import { readFile } from "node:fs/promises";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { setApiKey } from "@/ai/settings";
import { storeInVault } from "@/domains/documents/documents";
import { attachDocument, createObject, getObject } from "@/domains/inventory/objects";
import { addMonths, fillObjectFromReceipt } from "@/domains/inventory/receipt";
import { generateKey, parseKeyring } from "@/lib/crypto/field-encryption";
import { createTestDatabase, type TestDatabase } from "../support/database";
import { FakeAnthropic, reply } from "../support/fake-anthropic";

/**
 * « Un ticket sur un objet, et ça remplit tout » (30/12/2026), sur une vraie base et une fausse API Claude : seuls les
 * champs vides sont remplis, une photo ne part pas, un document non relié n'est pas lu. PDF fictif (le contenu lu est
 * celui que rend la fausse API).
 */
let db: TestDatabase;
let ai: FakeAnthropic;
const keyring = parseKeyring(`test:${generateKey()}`);
const today = "2026-12-30";
const deps = () => ({ keyring, env: { SYLAS_ANTHROPIC_BASE_URL: ai.url } });
const owner = "owner" as const;
const pdf = async (title: string, category: "facture" | "identite" = "facture") =>
  storeInVault(
    db.pool,
    keyring,
    { title, category },
    { name: "facture.pdf", bytes: await readFile("tests/fixtures/contrat-fictif.pdf") },
    owner,
  );
const ticket = (extra: Record<string, unknown> = {}) =>
  reply.json({
    found: true,
    merchant: "Boutique Exemple",
    purchasedOn: "2026-11-15",
    price: 219.99,
    brand: "Marque Fictive",
    model: "FR-70",
    serial: "",
    warrantyMonths: null,
    ...extra,
  });

beforeAll(async () => {
  db = await createTestDatabase("inventaire_ticket");
  ai = await new FakeAnthropic().start();
  await setApiKey(db.pool, keyring, ai.apiKey, owner);
});
afterAll(async () => {
  await ai?.stop();
  await db?.drop();
});

describe("ticket d'achat d'un objet", () => {
  it("remplit les champs vides, pose la garantie légale, et dit ce qu'il a fait", async () => {
    const objectId = await createObject(db.pool, { name: "Montre fictive" }, owner);
    const documentId = await pdf("Facture montre fictive");
    await attachDocument(db.pool, objectId, documentId, owner);
    ai.queue.push(ticket());
    expect(await fillObjectFromReceipt(db.pool, deps(), objectId, documentId, owner, today)).toEqual({
      status: "done",
      filled: ["purchasedOn", "price", "brand", "model", "warrantyUntil"],
      kept: [],
      merchant: "Boutique Exemple",
      legalWarranty: true,
    });
    expect(await getObject(db.pool, objectId)).toMatchObject({
      purchasedOn: "2026-11-15",
      priceCents: 21999,
      brand: "Marque Fictive",
      model: "FR-70",
      serial: null,
      warrantyUntil: "2028-11-15",
    });
    // Claude reçoit le nom de l'objet et le texte encadré, sans outil.
    const sent = ai.requests.at(-1)!.body as { messages: { content: string }[]; tools?: unknown };
    expect(sent.messages[0]!.content).toContain("Objet : Montre fictive");
    expect(sent.messages[0]!.content).toContain("<document>");
    expect(sent.tools).toBeUndefined();
    // Le journal d'audit garde les noms des champs, pas leurs valeurs.
    const details = (
      await db.pool.query(`SELECT details FROM audit_log WHERE action = 'inventory.object_read_by_ai' AND target = $1`, [objectId])
    ).rows[0].details;
    // L'identifiant du document est tiré au hasard : il peut contenir « 219 » sans que le prix y soit.
    const { document: _document, ...said } = details as { document?: string };
    expect(JSON.stringify(said)).not.toMatch(/219|Boutique|Fictive/);
  });

  it("ne remplace jamais ce qu'Alex a écrit ; une garantie écrite l'emporte sur la légale", async () => {
    const objectId = await createObject(
      db.pool,
      { name: "Casque fictif", price: 150, brand: "Marque d'Alex", purchasedOn: "2026-10-01" },
      owner,
    );
    const documentId = await pdf("Facture casque fictif");
    await attachDocument(db.pool, objectId, documentId, owner);
    ai.queue.push(ticket({ price: 199, serial: "SN-FICTIF-1", warrantyMonths: 36 }));
    const outcome = await fillObjectFromReceipt(db.pool, deps(), objectId, documentId, owner, today);
    expect(outcome).toMatchObject({
      status: "done",
      filled: ["model", "serial", "warrantyUntil"],
      kept: ["purchasedOn", "price", "brand"],
      legalWarranty: false,
    });
    // La garantie part de la date d'achat d'Alex, pas de celle du document.
    expect(await getObject(db.pool, objectId)).toMatchObject({
      priceCents: 15000,
      brand: "Marque d'Alex",
      serial: "SN-FICTIF-1",
      warrantyUntil: "2029-10-01",
    });
  });

  it("valeurs impossibles écartées ; document qui ne parle pas de l'objet : rien ne change", async () => {
    const objectId = await createObject(db.pool, { name: "Lampe fictive" }, owner);
    const documentId = await pdf("Facture lampe fictive");
    await attachDocument(db.pool, objectId, documentId, owner);
    ai.queue.push(ticket({ purchasedOn: "2031-01-01", price: -5, brand: "", model: "", warrantyMonths: 9999 }));
    expect(await fillObjectFromReceipt(db.pool, deps(), objectId, documentId, owner, today)).toMatchObject({
      status: "done",
      filled: [],
      kept: [],
    });
    ai.queue.push(ticket({ found: false }));
    expect(await fillObjectFromReceipt(db.pool, deps(), objectId, documentId, owner, today)).toMatchObject({ status: "not_found" });
    expect(await getObject(db.pool, objectId)).toMatchObject({ purchasedOn: null, priceCents: null, brand: null, warrantyUntil: null });
  });

  it("rien ne part chez Claude : document non relié, photo, papier d'identité", async () => {
    const objectId = await createObject(db.pool, { name: "Vélo fictif" }, owner);
    const before = ai.requests.length;
    const loose = await pdf("Facture d'autre chose");
    await expect(fillObjectFromReceipt(db.pool, deps(), objectId, loose, owner, today)).rejects.toThrow(/pas relié/);

    const photo = await storeInVault(
      db.pool,
      keyring,
      { title: "Ticket en photo", category: "facture" },
      { name: "ticket.png", bytes: PNG },
      owner,
    );
    await attachDocument(db.pool, objectId, photo, owner);
    expect(await fillObjectFromReceipt(db.pool, deps(), objectId, photo, owner, today)).toMatchObject({
      status: "unreadable",
      reason: /photo/,
    });

    const identity = await pdf("Carte fictive", "identite");
    await attachDocument(db.pool, objectId, identity, owner);
    expect(await fillObjectFromReceipt(db.pool, deps(), objectId, identity, owner, today)).toMatchObject({ status: "skipped" });
    expect(ai.requests.length).toBe(before);
  });

  it("ajoute des mois sans déborder du mois", () => {
    expect([addMonths("2026-11-15", 24), addMonths("2026-01-31", 1), addMonths("2024-02-29", 12), addMonths("2026-12-30", 2)]).toEqual([
      "2028-11-15",
      "2026-02-28",
      "2025-02-28",
      "2027-02-28",
    ]);
  });
});

// Un PNG d'un pixel : assez pour que le coffre reconnaisse une image.
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");
