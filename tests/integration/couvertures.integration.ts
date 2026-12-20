import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { generateKey, parseKeyring } from "@/lib/crypto/field-encryption";
import { getAction } from "@/actions/registry";
import { runAction } from "@/actions/run";
import { deleteVaultDocument, getDocument, storeInVault } from "@/domains/documents/documents";
import {
  analyzeCoverage,
  applyCoverageEnd,
  confirmCoverageField,
  coveragePageText,
  deleteCoverage,
  extractionPolicy,
  getCoverage,
  linkAmendment,
  listCoverages,
  setCoverageField,
  setCoverageKind,
  startManualCoverage,
} from "@/domains/documents/coverage";
import { createTestDatabase, type TestDatabase } from "../support/database";
import { FICTIVE_AMENDMENT, FICTIVE_CONTRACT, scannedPdf, textPdf } from "../support/fictive-pdf";

/**
 * Plan unique 37 : fiche de couverture lue sur place dans un PDF du coffre.
 * Documents FICTIFS. Rien ne part (aucun appel d'IA), rien n'est daté sur une supposition.
 */
let db: TestDatabase;
const keyring = parseKeyring(`test:${generateKey()}`);
const store = (title: string, bytes: Buffer, category: "sante" | "contrat" = "sante", name = "contrat.pdf") =>
  storeInVault(db.pool, keyring, { title, category }, { name, bytes }, "owner");
const count = async (sql: string) => (await db.pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM ${sql}`)).rows[0]!.n;

beforeAll(async () => {
  db = await createTestDatabase("couvertures");
});

afterAll(async () => {
  await db?.drop();
});

describe("contrat fictif lu sur place", () => {
  it("propose chaque valeur avec sa page et son extrait ; rien ne part, rien n'est daté, rien en clair", async () => {
    const aiBefore = await count("ai_calls");
    const tasksBefore = await count("items WHERE kind = 'task'");
    const id = await store("Mutuelle fictive 2027", textPdf(FICTIVE_CONTRACT));
    expect(await analyzeCoverage(db.pool, keyring, id, "owner")).toEqual({ status: "done", toCheck: 0 });

    const c = (await getCoverage(db.pool, keyring, id))!;
    expect(c).toMatchObject({
      kind: "contract",
      readStatus: "done",
      insurer: "Mutualité Exemple",
      periodStart: "2027-01-01",
      periodEnd: "2027-12-31",
    });
    expect(c.fields.insurer.citations).toEqual([{ page: 1, excerpt: "Organisme : Mutualité Exemple" }]);
    expect(c.fields.guarantees.items).toHaveLength(3);
    expect(c.fields.guarantees.items.every((i) => i.citation?.page === 2)).toBe(true);
    expect(c.fields.proofs.items[0]!.citation).toEqual({ page: 3, excerpt: "- Facture originale de l'hôpital" });

    // L'extrait se relit dans sa page (zone protégée), et l'ouverture est notée à l'audit.
    const page = await coveragePageText(db.pool, keyring, id, 3, "owner");
    expect(page.text).toContain("- Facture originale de l'hôpital");
    expect(page.pages).toBe(3);
    await expect(coveragePageText(db.pool, keyring, id, 4, "owner")).rejects.toThrow(/page introuvable/);

    // Aucun envoi, aucune tâche, aucune échéance.
    expect(await count("ai_calls")).toBe(aiBefore);
    expect(await count("ai_proposals")).toBe(0);
    expect(await count("items WHERE kind = 'task'")).toBe(tasksBefore);
    expect((await getDocument(db.pool, id, keyring))!.expiresOn).toBeNull();

    // Rien de lisible en base ni au journal.
    const dump = JSON.stringify([
      (await db.pool.query(`SELECT * FROM document_coverages`)).rows,
      (await db.pool.query(`SELECT payload FROM events WHERE type = 'document.coverage_changed'`)).rows,
      (await db.pool.query(`SELECT details FROM audit_log WHERE action LIKE 'documents.coverage%'`)).rows,
    ]);
    for (const secret of ["Mutualité", "HX-2027", "2500", "2 500", "Chirurgie", "2027-12-31"]) expect(dump).not.toContain(secret);
    expect(dump).toContain('"action":"analyzed"');
  });

  it("vérifier, corriger, relire : ce qu'Alex a vérifié ou saisi ne bouge plus ; l'échéance attend la vérification", async () => {
    const id = await store("Mutuelle fictive bis", textPdf([[...FICTIVE_CONTRACT[0]!, "Mention unique 1"], ...FICTIVE_CONTRACT.slice(1)]));
    await analyzeCoverage(db.pool, keyring, id, "owner");
    await expect(applyCoverageEnd(db.pool, keyring, id, "owner")).rejects.toThrow(/n'est pas vérifiée/);

    await confirmCoverageField(db.pool, keyring, { documentId: id, field: "periodEnd" }, "owner");
    await setCoverageField(
      db.pool,
      keyring,
      { documentId: id, field: "exclusions", value: ["Séjours en maison de repos", "Cure thermale (ajoutée)"] },
      "owner",
    );
    let c = (await getCoverage(db.pool, keyring, id))!;
    expect(c.fields.periodEnd.status).toBe("confirmed");
    // Une ligne gardée telle quelle garde sa source ; une ligne ajoutée n'en a pas.
    expect(c.fields.exclusions).toMatchObject({ status: "manual" });
    expect(c.fields.exclusions.items.map((i) => i.citation?.page ?? null)).toEqual([2, null]);
    await expect(confirmCoverageField(db.pool, keyring, { documentId: id, field: "exclusions" }, "owner")).rejects.toThrow(
      /seule une valeur proposée/,
    );
    await expect(
      setCoverageField(db.pool, keyring, { documentId: id, field: "periodStart", value: "1er janvier" }, "owner"),
    ).rejects.toThrow(/AAAA-MM-JJ/);

    await analyzeCoverage(db.pool, keyring, id, "owner");
    c = (await getCoverage(db.pool, keyring, id))!;
    expect(c.fields.periodEnd.status).toBe("confirmed");
    expect(c.fields.exclusions.items.map((i) => i.text)).toEqual(["Séjours en maison de repos", "Cure thermale (ajoutée)"]);
    expect(c.fields.insurer.status).toBe("proposed");

    expect(await applyCoverageEnd(db.pool, keyring, id, "owner")).toBe("2027-12-31");
    expect((await getDocument(db.pool, id, keyring))!.expiresOn).toBe("2027-12-31");
  });

  it("une valeur contradictoire se tranche en gardant une des valeurs lues, avec sa page", async () => {
    const id = await store(
      "Assurance contradictoire",
      textPdf([["Organisme : Mutualité Exemple", "Date d'effet : 01/01/2027"], ["Organisme : Assurance Fictive SA"]]),
      "contrat",
    );
    await analyzeCoverage(db.pool, keyring, id, "owner");
    expect((await getCoverage(db.pool, keyring, id))!.fields.insurer).toMatchObject({ status: "to_check", reason: "contradictory" });
    await setCoverageField(db.pool, keyring, { documentId: id, field: "insurer", value: "Assurance Fictive SA" }, "owner");
    expect((await getCoverage(db.pool, keyring, id))!.fields.insurer).toMatchObject({
      value: "Assurance Fictive SA",
      status: "manual",
      citations: [{ page: 2, excerpt: "Organisme : Assurance Fictive SA" }],
    });
  });
});

describe("scan, photo et extraction interdite", () => {
  it("un scan sans texte : fiche illisible, tout à vérifier, saisie à la main", async () => {
    const id = await store("Mutuelle scannée", scannedPdf());
    expect(await analyzeCoverage(db.pool, keyring, id, "owner")).toEqual({ status: "unreadable", toCheck: 9 });
    const c = (await getCoverage(db.pool, keyring, id))!;
    expect(c).toMatchObject({ readStatus: "unreadable", manualReason: "aucun texte lisible dans ce PDF (un scan ?)", illegiblePages: [1] });
    expect(c.fields.periodEnd).toMatchObject({ value: null, status: "to_check", reason: "illegible" });
    await setCoverageField(db.pool, keyring, { documentId: id, field: "periodEnd", value: "2027-12-31" }, "owner");
    expect((await getCoverage(db.pool, keyring, id))!.fields.periodEnd).toMatchObject({
      value: "2027-12-31",
      status: "manual",
      citations: [],
    });
  });

  it("une photo n'est pas lue (pas de reconnaissance de texte locale) : la saisie à la main dit pourquoi", async () => {
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]);
    const id = await store("Carte de mutuelle (photo)", png, "sante", "carte.png");
    await expect(analyzeCoverage(db.pool, keyring, id, "owner")).rejects.toThrow(/une photo ne se lit pas sur place/);
    await startManualCoverage(db.pool, keyring, id, "contract", "owner");
    expect((await getCoverage(db.pool, keyring, id))!).toMatchObject({
      readStatus: "manual",
      manualReason: "une photo ne se lit pas sur place (pas de reconnaissance de texte)",
      toCheck: 9,
    });
    await expect(startManualCoverage(db.pool, keyring, id, "contract", "owner")).rejects.toThrow(/déjà une fiche/);
  });

  it("la politique : papiers d'identité jamais, Paperless pas rapatrié, PDF du coffre lu sur place", () => {
    expect(extractionPolicy({ storage: "vault", category: "identite", mimeType: "application/pdf" })).toMatchObject({ allowed: false });
    expect(extractionPolicy({ storage: "paperless", category: "contrat", mimeType: null })).toMatchObject({
      allowed: false,
      reason: "le fichier est dans Paperless : SYLAS ne le rapatrie pas pour le lire",
    });
    expect(extractionPolicy({ storage: "vault", category: "sante", mimeType: "application/pdf" })).toEqual({ allowed: true });
  });
});

describe("avenant et doublon", () => {
  it("un avenant se reconnaît, se rattache au contrat de même numéro et en remplace la garantie", async () => {
    const contract = await store("Mutuelle — contrat 2027", textPdf(FICTIVE_CONTRACT));
    await analyzeCoverage(db.pool, keyring, contract, "owner");
    const amendment = await store("Mutuelle — avenant 1", textPdf(FICTIVE_AMENDMENT));
    await analyzeCoverage(db.pool, keyring, amendment, "owner");

    const a = (await getCoverage(db.pool, keyring, amendment))!;
    expect(a.kind).toBe("amendment");
    expect(a.baseSuggestion?.documentId).toBeDefined();
    await expect(linkAmendment(db.pool, { documentId: contract, baseDocumentId: amendment }, "owner")).rejects.toThrow(/seul un avenant/);
    await linkAmendment(db.pool, { documentId: amendment, baseDocumentId: contract }, "owner");
    expect((await getCoverage(db.pool, keyring, amendment))!).toMatchObject({ baseDocumentId: contract, baseSuggestion: null });

    const c = (await getCoverage(db.pool, keyring, contract))!;
    expect(c.amendments.map((x) => [x.documentId, x.effectiveOn])).toEqual([[amendment, "2027-07-01"]]);
    const hospital = c.effective!.guarantees.find((g) => g.text.startsWith("Hospitalisation"))!;
    expect(hospital).toMatchObject({ fromAmendment: amendment });
    expect(hospital.text).toContain("4 000 €");
    // Le contrat lui-même n'est pas réécrit : sa garantie d'origine reste, avec sa page.
    expect(c.fields.guarantees.items[0]!.text).toContain("2 500 €");

    // Un contrat qui devient avenant perd ses avenants ; un document effacé libère le rattachement.
    await setCoverageKind(db.pool, { documentId: contract, kind: "contract" }, "owner");
    await deleteVaultDocument(db.pool, contract, "owner");
    expect((await getCoverage(db.pool, keyring, amendment))!.baseDocumentId).toBeNull();
  });

  it("doublon : le même fichier déposé deux fois, ou le même contrat à la même date, est signalé des deux côtés", async () => {
    const first = await store("Contrat déposé une fois", textPdf(FICTIVE_CONTRACT), "contrat");
    const second = await store("Contrat déposé deux fois", textPdf(FICTIVE_CONTRACT), "contrat");
    const sameNumber = await store(
      "Même contrat, autre mise en page",
      textPdf([[...FICTIVE_CONTRACT[0]!, "Exemplaire de l'assuré"]]),
      "contrat",
    );
    for (const id of [first, second, sameNumber]) await analyzeCoverage(db.pool, keyring, id, "owner");

    const dupOf = async (id: string) => (await getCoverage(db.pool, keyring, id))!.duplicates;
    expect((await dupOf(second)).find((d) => d.documentId === first)?.reason).toBe("same_file");
    expect((await dupOf(first)).find((d) => d.documentId === second)?.reason).toBe("same_file");
    expect((await dupOf(sameNumber)).find((d) => d.documentId === first)?.reason).toBe("same_contract");
    // Rien n'est supprimé tout seul : les trois fiches existent.
    const listed = (await listCoverages(db.pool, keyring)).map((c) => c.documentId);
    for (const id of [first, second, sameNumber]) expect(listed).toContain(id);

    await deleteCoverage(db.pool, second, "owner");
    expect(await getCoverage(db.pool, keyring, second)).toBeNull();
    expect(await getDocument(db.pool, second, keyring)).toBeDefined();
  });
});

describe("droits", () => {
  it("toutes les actions demandent une connexion récente et sont fermées aux agents ; une IA ne peut pas lire un contrat", async () => {
    for (const name of [
      "documents.coverage.analyze",
      "documents.coverage.manual",
      "documents.coverage.field.set",
      "documents.coverage.field.confirm",
      "documents.coverage.link",
      "documents.coverage.kind",
      "documents.coverage.apply_end",
      "documents.coverage.delete",
    ] as const) {
      expect(getAction(name)).toMatchObject({ module: "documents", agents: "forbidden", recentAuth: true });
    }
    const id = await store("Contrat pour les droits", textPdf(FICTIVE_CONTRACT), "contrat");
    await expect(
      runAction(db.pool, { kind: "agent", agentId: "test", approved: true }, "documents.coverage.analyze", { documentId: id }),
    ).rejects.toThrow();
    expect(await getCoverage(db.pool, keyring, id)).toBeNull();
  });
});
