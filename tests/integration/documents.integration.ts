import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { generateKey, parseKeyring } from "@/lib/crypto/field-encryption";
import { getItem } from "@/lib/items/items";
import { listLinks } from "@/lib/items/links";
import { createLogger } from "@/lib/logger";
import { listNotifications } from "@/lib/notifications/notifications";
import { getTask } from "@/domains/tasks/tasks";
import {
  countExpiringDocuments,
  deleteVaultDocument,
  getDocument,
  listDocuments,
  readVaultFile,
  storeInVault,
  updateDocument,
} from "@/domains/documents/documents";
import { MEDICAL_TITLE } from "@/domains/documents/format";
import { listImports, queueCapture, retryImport } from "@/domains/documents/imports";
import { createRenewalTasks } from "@/automations/document-reminders";
import { connectPaperless, openPaperlessFile, PAPERLESS_CONNECTOR_ID } from "@/connectors/documents-accounts";
import { paperlessConnector } from "@/connectors/paperless";
import { createPaperlessApi } from "@/connectors/paperless/api";
import { runConnectorPush, runConnectorSync } from "@/connectors/runner";
import { getConnector } from "@/connectors/store";
import { createTestDatabase, type TestDatabase } from "../support/database";
import { FAKE_PAPERLESS_TOKEN, FakePaperless } from "../support/fake-paperless";

/**
 * Module Documents du lot 3 (ADR 0025) : coffre chiffré, expirations, et
 * Paperless-ngx contre un faux serveur (lecture des fiches, envoi des
 * fichiers, suivi des tâches, suppressions, doublons, jeton refusé).
 */
let db: TestDatabase;
let paperless: FakePaperless;
const keyring = parseKeyring(`test:${generateKey()}`);
const logger = createLogger("error", {}, () => {});
let clock = new Date("2026-12-03T09:00:00Z");
const definition = paperlessConnector(undefined, () => clock);
const pdf = (text: string) => Buffer.from(`%PDF-1.7\n${text}\n%%EOF\n`);

async function sync() {
  return runConnectorSync(db.pool, keyring, (await getConnector(db.pool, PAPERLESS_CONNECTOR_ID))!, definition, logger, "manual");
}
async function push() {
  return runConnectorPush(db.pool, keyring, (await getConnector(db.pool, PAPERLESS_CONNECTOR_ID))!, definition, logger);
}
async function byPaperlessId(id: number) {
  const row = (await db.pool.query<{ item_id: string }>(`SELECT item_id FROM documents WHERE paperless_id = $1`, [id])).rows[0];
  return row ? getDocument(db.pool, row.item_id) : undefined;
}

beforeAll(async () => {
  db = await createTestDatabase("documents");
  paperless = await new FakePaperless().start();
});

afterAll(async () => {
  await paperless?.stop();
  await db?.drop();
});

describe("coffre chiffré", () => {
  it("chiffre fichier, nom et titre, et cache le titre d'un document de santé", async () => {
    const id = await storeInVault(
      db.pool,
      keyring,
      { title: "Résultats prise de sang", category: "sante", documentDate: "2026-11-20" },
      { name: "analyses-novembre.pdf", bytes: pdf("Cholestérol : élevé") },
      "owner",
      { ipAddress: "100.64.0.1" },
    );
    expect((await getItem(db.pool, id))!.title).toBe(MEDICAL_TITLE);
    // Sans le trousseau (connexion pas récente) : ni titre réel ni nom de fichier.
    expect(await getDocument(db.pool, id)).toMatchObject({
      title: MEDICAL_TITLE,
      fileName: null,
      storage: "vault",
      mimeType: "application/pdf",
    });
    expect(await getDocument(db.pool, id, keyring)).toMatchObject({ title: "Résultats prise de sang", fileName: "analyses-novembre.pdf" });
    const file = await readVaultFile(db.pool, keyring, id, "owner");
    expect(file.bytes.toString()).toContain("Cholestérol");

    const stored = (
      await db.pool.query(
        `SELECT to_jsonb(d) AS row, f.content_enc FROM documents d JOIN document_files f ON f.document_item_id = d.item_id`,
      )
    ).rows[0];
    expect(JSON.stringify(stored.row)).not.toMatch(/Cholest|analyses-novembre|prise de sang/);
    expect((stored.content_enc as Buffer).includes(Buffer.from("Cholest"))).toBe(false);
    const audits = (await db.pool.query(`SELECT action, details::text FROM audit_log WHERE target = $1 ORDER BY id`, [id])).rows;
    expect(audits.map((a) => a.action)).toEqual(["documents.vault_uploaded", "documents.vault_downloaded"]);
    expect(JSON.stringify(audits)).not.toMatch(/prise de sang|analyses/);
  });

  it("refuse ce qui n'est ni un PDF ni une image, quel que soit son nom, et un fichier trop lourd", async () => {
    await expect(
      storeInVault(
        db.pool,
        keyring,
        { title: "Faux", category: "identite" },
        { name: "faux.pdf", bytes: Buffer.from("<html></html>") },
        "owner",
      ),
    ).rejects.toThrow(/format non accepté/);
    await expect(
      storeInVault(
        db.pool,
        keyring,
        { title: "Gros", category: "identite" },
        { name: "gros.pdf", bytes: Buffer.alloc(21 * 1024 * 1024, 0x25) },
        "owner",
      ),
    ).rejects.toThrow(/20 Mo/);
  });

  it("modifie la fiche (titre, catégorie, expiration) et efface vraiment le fichier", async () => {
    const id = await storeInVault(
      db.pool,
      keyring,
      { title: "Passeport", category: "identite", expiresOn: "2027-01-10", remindDays: 60 },
      { name: "passeport.jpg", bytes: Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]) },
      "owner",
    );
    expect((await getItem(db.pool, id))!.title).toBe("Passeport");
    const moved = await updateDocument(db.pool, keyring, id, { category: "sante", title: "Ordonnance lunettes" }, "owner");
    expect(moved).toMatchObject({ category: "sante", title: "Ordonnance lunettes" });
    expect((await getItem(db.pool, id))!.title).toBe(MEDICAL_TITLE);
    await updateDocument(db.pool, keyring, id, { category: "identite", title: "Passeport" }, "owner");
    expect((await getItem(db.pool, id))!.title).toBe("Passeport");

    expect((await listDocuments(db.pool, { q: "passep" })).documents.map((d) => d.title)).toEqual(["Passeport"]);
    expect((await listDocuments(db.pool, { expiring: true }, null, "2026-12-03")).documents.map((d) => d.title)).toEqual(["Passeport"]);
    expect(await countExpiringDocuments(db.pool, "2026-12-03")).toEqual({ expired: 0, soon: 1 });
    // Le titre chiffré d'un document de santé n'est jamais cherché.
    expect((await listDocuments(db.pool, { q: "sang" })).documents).toEqual([]);

    const throwaway = await storeInVault(
      db.pool,
      keyring,
      { title: "Brouillon", category: "autre" },
      { name: "b.pdf", bytes: pdf("x") },
      "owner",
    );
    await deleteVaultDocument(db.pool, throwaway, "owner");
    expect(await getDocument(db.pool, throwaway)).toBeUndefined();
    expect((await db.pool.query(`SELECT 1 FROM document_files WHERE document_item_id = $1`, [throwaway])).rowCount).toBe(0);
    expect((await getItem(db.pool, throwaway))!.archived_at).not.toBeNull();
  });
});

describe("règle « Documents qui expirent »", () => {
  it("crée une tâche « Renouveler » une seule fois par date d'expiration, sans titre pour la santé", async () => {
    const medical = await storeInVault(
      db.pool,
      keyring,
      { title: "Carte de groupe sanguin", category: "sante", expiresOn: "2026-12-20" },
      { name: "carte.png", bytes: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]) },
      "owner",
    );
    expect(await createRenewalTasks(db.pool, "2026-12-03", "automation:documents-qui-expirent", true)).toHaveLength(2);
    expect(await createRenewalTasks(db.pool, "2026-12-03", "automation:documents-qui-expirent", false)).toHaveLength(2);
    expect(await createRenewalTasks(db.pool, "2026-12-04", "automation:documents-qui-expirent", false)).toEqual([]);
    const taskOf = async (id: string) => {
      const link = (await listLinks(db.pool, id)).find((l) => l.item.kind === "task")!;
      return (await getTask(db.pool, link.item.id))!;
    };
    expect(await taskOf(medical)).toMatchObject({
      title: "Renouveler un document médical (voir Documents)",
      dueOn: "2026-12-20",
      importance: 2,
    });
    const passport = (await listDocuments(db.pool, { q: "Passeport" })).documents[0]!;
    expect(await taskOf(passport.id)).toMatchObject({ title: "Renouveler : Passeport", dueOn: "2027-01-10" });
    // Nouvelle date après renouvellement : une nouvelle tâche le moment venu.
    await updateDocument(db.pool, keyring, passport.id, { expiresOn: "2027-01-25" }, "owner");
    expect(await createRenewalTasks(db.pool, "2026-12-05", "automation:documents-qui-expirent", false)).toEqual([passport.id]);
  });
});

describe("Paperless-ngx", () => {
  it("n'enregistre le connecteur qu'après avoir essayé le jeton", async () => {
    await expect(connectPaperless(db.pool, keyring, { baseUrl: paperless.url, token: "mauvais-jeton-0123" }, "owner")).rejects.toThrow(
      /jeton refusé/,
    );
    paperless.tooOld = true;
    await expect(connectPaperless(db.pool, keyring, { baseUrl: paperless.url, token: FAKE_PAPERLESS_TOKEN }, "owner")).rejects.toThrow(
      /trop ancien/,
    );
    paperless.tooOld = false;
    expect(await getConnector(db.pool, PAPERLESS_CONNECTOR_ID)).toBeUndefined();
    expect(
      await connectPaperless(
        db.pool,
        keyring,
        { baseUrl: paperless.url, publicUrl: "https://sylas.example.test:8010", token: FAKE_PAPERLESS_TOKEN, contextId: "perso" },
        "owner",
      ),
    ).toEqual({ documents: 0 });
    const connector = (await getConnector(db.pool, PAPERLESS_CONNECTOR_ID))!;
    expect(connector).toMatchObject({ kind: "paperless", enabled: true });
    expect(JSON.stringify(connector)).not.toContain(FAKE_PAPERLESS_TOKEN);
  });

  it("range les fiches de Paperless, devine la catégorie, et garde ce qui est propre à SYLAS", async () => {
    const invoice = paperless.addDocument({ title: "Facture Proximus novembre", correspondent: 1, document_type: 1, tags: [1] });
    const warranty = paperless.addDocument({ title: "Garantie lave-linge", document_type: 3, created: "2025-06-01" });
    const letter = paperless.addDocument({ title: "Courrier commune" });
    expect(await sync()).toMatchObject({ status: "ok", created: 3 });
    const first = (await byPaperlessId(invoice))!;
    expect(first).toMatchObject({
      storage: "paperless",
      category: "facture",
      correspondent: "Proximus",
      documentType: "Facture",
      tags: ["maison"],
      contextId: "perso",
      paperless: { id: invoice, url: `https://sylas.example.test:8010/documents/${invoice}/details` },
    });
    expect((await byPaperlessId(warranty))!.category).toBe("garantie");
    expect((await byPaperlessId(letter))!.category).toBe("autre");

    // Alex range la facture dans un autre contexte et une autre catégorie ; Paperless change son titre.
    await updateDocument(db.pool, keyring, first.id, { category: "administratif", contextId: null, expiresOn: "2027-02-01" }, "owner");
    await expect(updateDocument(db.pool, keyring, first.id, { title: "Autre titre" }, "owner")).rejects.toThrow(/Paperless/);
    await expect(updateDocument(db.pool, keyring, first.id, { category: "identite" }, "owner")).rejects.toThrow(/coffre/);
    paperless.editDocument(invoice, { title: "Facture Proximus 11/2026", tags: [1, 2] });
    expect(await sync()).toMatchObject({ status: "ok", updated: 1 });
    expect(await byPaperlessId(invoice)).toMatchObject({
      title: "Facture Proximus 11/2026",
      tags: ["maison", "voiture"],
      category: "administratif",
      contextId: null,
      expiresOn: "2027-02-01",
    });
    // Rejouer ne change rien.
    expect(await sync()).toMatchObject({ status: "ok", created: 0, updated: 0 });
  });

  it("repère les documents supprimés dans Paperless au contrôle complet (toutes les 6 heures)", async () => {
    const letter = (await byPaperlessId(3))!;
    paperless.deleteDocument(3);
    expect(await sync()).toMatchObject({ created: 0, updated: 0 });
    expect(await byPaperlessId(3)).toBeDefined();
    clock = new Date(clock.getTime() + 7 * 3_600_000);
    expect(await sync()).toMatchObject({ updated: 1 });
    expect(await byPaperlessId(3)).toBeUndefined();
    expect((await getItem(db.pool, letter.id))!.archived_at).not.toBeNull();
  });

  it("rebrancher Paperless relit toutes les fiches (Paperless restauré seul)", async () => {
    // La sauvegarde de Paperless date d'avant le changement de titre : sa fiche y est plus ancienne que la dernière lecture.
    Object.assign(paperless.documents.get(1)!, {
      title: "Facture Proximus novembre",
      tags: [1],
      modified: "2026-11-20T08:00:00.000000+00:00",
    });
    expect(await sync()).toMatchObject({ status: "ok", updated: 0 });
    expect((await byPaperlessId(1))!.title).toBe("Facture Proximus 11/2026");

    await connectPaperless(
      db.pool,
      keyring,
      { baseUrl: paperless.url, publicUrl: "https://sylas.example.test:8010", token: FAKE_PAPERLESS_TOKEN, contextId: "perso" },
      "owner",
    );
    expect(await sync()).toMatchObject({ status: "ok", created: 0, updated: 1 });
    // Ce qu'Alex a décidé dans SYLAS reste.
    expect(await byPaperlessId(1)).toMatchObject({
      title: "Facture Proximus novembre",
      tags: ["maison"],
      category: "administratif",
      contextId: null,
      expiresOn: "2027-02-01",
    });
  });

  it("envoie une photo du Raccourci à Paperless et suit la tâche jusqu'au document", async () => {
    const photo = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from("ticket de caisse")]);
    const result = await queueCapture(
      db.pool,
      keyring,
      { fileName: "IMG_0042.jpeg", bytes: photo, title: "Ticket Brico", category: "garantie" },
      "owner",
    );
    expect(result).toMatchObject({ destination: "paperless", documentId: null });
    await push();
    const [task] = [...paperless.tasks.values()];
    expect(task!.upload).toMatchObject({ title: "Ticket Brico", fileName: "IMG_0042.jpg", contentType: "image/jpeg" });
    expect(task!.upload.content.equals(photo)).toBe(true);
    // Paperless n'a pas encore fini : on attend.
    await db.pool.query(`UPDATE document_imports SET next_attempt_at = now()`);
    await push();
    expect((await listImports(db.pool, keyring, { revealSensitive: false }))[0]).toMatchObject({ status: "sent" });
    paperless.consume();
    await db.pool.query(`UPDATE document_imports SET next_attempt_at = now()`);
    await push();
    const [done] = await listImports(db.pool, keyring, { revealSensitive: false });
    expect(done).toMatchObject({ status: "done", destination: "paperless", title: "Ticket Brico" });
    // La catégorie choisie l'emporte sur le type deviné par Paperless (« Facture »).
    expect(await getDocument(db.pool, done!.documentId!)).toMatchObject({
      category: "garantie",
      correspondent: "Proximus",
      title: "Ticket Brico",
    });
    expect((await db.pool.query(`SELECT content_enc FROM document_imports WHERE id = $1`, [done!.id])).rows[0].content_enc).toBeNull();

    // Le même fichier une seconde fois : doublon chez Paperless, relié au document existant.
    await queueCapture(db.pool, keyring, { fileName: "encore.jpg", bytes: photo }, "owner");
    await push();
    paperless.consume();
    await db.pool.query(`UPDATE document_imports SET next_attempt_at = now()`);
    await push();
    const again = (await listImports(db.pool, keyring, { revealSensitive: false })).find((i) => i.id !== done!.id)!;
    expect(again).toMatchObject({ status: "done", documentId: done!.documentId });
  });

  it("note un refus de Paperless, prévient sans titre, et réessaie sur demande", async () => {
    await queueCapture(
      db.pool,
      keyring,
      { fileName: "flou.pdf", bytes: pdf("illisible"), title: "Contrat mutuelle", category: "contrat" },
      "owner",
    );
    await push();
    paperless.rejectNext = "fichier illisible";
    paperless.consume();
    await db.pool.query(`UPDATE document_imports SET next_attempt_at = now()`);
    await push();
    const failed = (await listImports(db.pool, keyring, { revealSensitive: false }))[0]!;
    expect(failed).toMatchObject({ status: "failed", lastError: "Paperless a refusé le document : fichier illisible" });
    const [notice] = await listNotifications(db.pool);
    expect(notice).toMatchObject({ title: "Un document n'a pas pu être rangé", href: "/documents#a-ranger" });
    expect(JSON.stringify(notice)).not.toContain("mutuelle");

    await retryImport(db.pool, failed.id, "owner");
    await push();
    paperless.consume();
    await db.pool.query(`UPDATE document_imports SET next_attempt_at = now()`);
    await push();
    expect((await listImports(db.pool, keyring, { revealSensitive: false })).find((i) => i.id === failed.id)).toMatchObject({
      status: "done",
    });
    await expect(retryImport(db.pool, failed.id, "owner")).rejects.toThrow(/rien à réessayer/);
  });

  it("donne le fichier d'un document Paperless sans jamais exposer le jeton", async () => {
    const download = (await openPaperlessFile(db.pool, keyring, PAPERLESS_CONNECTOR_ID, 1))!;
    expect(download.contentType).toBe("application/pdf");
    expect(Buffer.from(await new Response(download.body).arrayBuffer()).toString()).toContain("Facture Proximus");
    expect(await openPaperlessFile(db.pool, keyring, PAPERLESS_CONNECTOR_ID, 999)).toBeNull();
    // Le jeton ne part qu'à l'adresse configurée, et toujours avec la version 10 de l'API.
    expect(paperless.requests.every((r) => r.accept === "*/*" || r.accept === "application/json; version=10")).toBe(true);
    await expect(createPaperlessApi({ baseUrl: paperless.url, token: FAKE_PAPERLESS_TOKEN }).task("../../admin")).resolves.toBeNull();
  });

  it("passe « à réautoriser » quand Paperless refuse le jeton", async () => {
    paperless.token = "jeton-renouvele-dans-paperless";
    expect(await sync()).toMatchObject({ status: "error" });
    expect((await getConnector(db.pool, PAPERLESS_CONNECTOR_ID))!.status).toBe("needs_auth");
    paperless.token = FAKE_PAPERLESS_TOKEN;
  });
});
