import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { generateKey, parseKeyring } from "@/lib/crypto/field-encryption";
import { getAction } from "@/actions/registry";
import { storeInVault } from "@/domains/documents/documents";
import { analyzeCoverage, confirmCoverageField, getCoverage } from "@/domains/documents/coverage";
import { acceptHint, activateCoverage, dismissHint, getHint, linkAnnex, requestAnnexTask } from "@/domains/documents/employment";
import { createClaim, deleteClaim, listClaims, setClaimProof, setClaimReminder, setClaimStatus } from "@/domains/documents/claims";
import { REMINDER_TITLES } from "@/domains/documents/employment-insurance";
import { createTestDatabase, type TestDatabase } from "../support/database";
import { FICTIVE_ANNEX, FICTIVE_EMPLOYMENT, textPdf } from "../support/fictive-pdf";

/**
 * Plan unique 38 : assurance de l'employeur et suivi des remboursements.
 * Documents FICTIFS. Rien n'est envoyé ; aucune garantie ne s'active sur une mention.
 */
let db: TestDatabase;
const keyring = parseKeyring(`test:${generateKey()}`);
const TODAY = "2026-12-20";
const store = (title: string, pages: string[][], category: "contrat" | "sante" = "contrat") =>
  storeInVault(db.pool, keyring, { title, category }, { name: "document.pdf", bytes: textPdf(pages) }, "owner");
const n = async (sql: string, params: unknown[] = []) =>
  (await db.pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM ${sql}`, params)).rows[0]!.n;
const task = async (id: string | null) =>
  id
    ? (
        await db.pool.query<{ title: string; due_on: string | null; notes: string | null; archived: boolean }>(
          `SELECT i.title, t.due_on::text, i.summary AS notes, i.archived_at IS NOT NULL AS archived FROM tasks t JOIN items i ON i.id = t.item_id WHERE t.item_id = $1`,
          [id],
        )
      ).rows[0]
    : undefined;
const reminderOf = async (claimId: string) =>
  (await db.pool.query<{ reminder_task_id: string | null }>(`SELECT reminder_task_id FROM coverage_claims WHERE id = $1`, [claimId]))
    .rows[0]!.reminder_task_id;

let employment: string;
let annex: string;

beforeAll(async () => {
  db = await createTestDatabase("assurance_employeur");
});

afterAll(async () => {
  await db?.drop();
});

describe("au dépôt d'un contrat de travail", () => {
  it("relève la mention d'assurance et l'annexe citée, sans rien créer d'autre", async () => {
    const tasksBefore = await n("items WHERE kind = 'task'");
    employment = await store("Contrat de travail Exemple SA", FICTIVE_EMPLOYMENT);
    const hint = (await getHint(db.pool, keyring, employment))!;
    expect(hint).toMatchObject({ status: "proposed", duplicateOf: null });
    expect(hint.mentions[0]!.page).toBe(2);
    expect(hint.annexes.map((a) => a.label)).toEqual(["annexe 3"]);
    expect(await getCoverage(db.pool, keyring, employment)).toBeNull();
    expect(await n("items WHERE kind = 'task'")).toBe(tasksBefore);
    expect(await n("ai_calls")).toBe(0);
    const dump = JSON.stringify((await db.pool.query(`SELECT * FROM coverage_hints`)).rows);
    expect(dump).not.toMatch(/hospitalisation|annexe 3|Exemple SA/i);
  });

  it("le même fichier déposé deux fois n'est proposé qu'une fois", async () => {
    const twice = await store("Contrat de travail, copie", FICTIVE_EMPLOYMENT);
    expect(await getHint(db.pool, keyring, twice)).toMatchObject({ status: "duplicate", duplicateOf: employment });
    await expect(acceptHint(db.pool, keyring, twice, "owner")).rejects.toThrow(/déjà été déposé/);
  });

  it("un document qui n'est pas un contrat de travail, ou rangé en santé, n'est pas regardé", async () => {
    const annexDoc = await store("Annexe 3 (règlement)", FICTIVE_ANNEX, "sante");
    expect(await getHint(db.pool, keyring, annexDoc)).toBeNull();
    annex = annexDoc;
  });
});

describe("couverture à confirmer, annexe, activation", () => {
  it("la mention seule ne suffit jamais : à confirmer, activation refusée", async () => {
    await acceptHint(db.pool, keyring, employment, "owner");
    const c = (await getCoverage(db.pool, keyring, employment))!;
    expect(c).toMatchObject({ origin: "employment", activation: "pending", annex: null });
    expect(c.mentions).toHaveLength(1);
    expect(c.annexesRequested.map((a) => a.label)).toEqual(["annexe 3"]);
    expect((await getHint(db.pool, keyring, employment))!.status).toBe("accepted");
    await expect(activateCoverage(db.pool, keyring, { documentId: employment }, "owner")).rejects.toThrow(
      /la mention de l'employeur ne suffit pas/,
    );
    await expect(dismissHint(db.pool, keyring, employment, "owner")).rejects.toThrow(/une fiche existe déjà/);
  });

  it("demander l'annexe : une tâche sur demande, rien d'envoyé", async () => {
    const id = await requestAnnexTask(db.pool, keyring, { documentId: employment, label: "annexe 3" }, "owner");
    expect((await task(id))!.title).toBe("Demander « annexe 3 » de l'assurance à l'employeur");
    await expect(requestAnnexTask(db.pool, keyring, { documentId: employment, label: "annexe 9" }, "owner")).rejects.toThrow(/pas citée/);
    expect(await n("mail_outbox")).toBe(0);
  });

  it("l'annexe lue mais pas vérifiée n'active rien ; une fois ses garanties vérifiées, la couverture s'active", async () => {
    await analyzeCoverage(db.pool, keyring, annex, "owner");
    await expect(linkAnnex(db.pool, { documentId: annex, annexDocumentId: employment }, "owner")).rejects.toThrow(
      /seule une couverture d'employeur/,
    );
    await linkAnnex(db.pool, { documentId: employment, annexDocumentId: annex }, "owner");
    await expect(activateCoverage(db.pool, keyring, { documentId: employment }, "owner")).rejects.toThrow(/aucune garantie vérifiée/);
    for (const field of ["guarantees", "proofs", "deadlines"] as const) {
      await confirmCoverageField(db.pool, keyring, { documentId: annex, field }, "owner");
    }
    expect(await activateCoverage(db.pool, keyring, { documentId: employment }, "owner")).toEqual({ activated: true, ended: [] });
    const c = (await getCoverage(db.pool, keyring, employment))!;
    expect(c.activation).toBe("active");
    expect(c.verified).toMatchObject({
      source: "annex",
      guarantees: ["Hospitalisation : frais réels, plafond 5 000 € par an", "Soins ambulatoires liés : 80 %"],
    });
  });
});

describe("demandes de remboursement", () => {
  const guarantee = "Hospitalisation : frais réels, plafond 5 000 € par an";

  it("rappel calculé à partir du fait et de la clause vérifiée, sous un titre neutre ; rien en clair, rien d'envoyé", async () => {
    const { id, deadlineOn } = await createClaim(
      db.pool,
      keyring,
      {
        coverageDocumentId: employment,
        triggerKind: "hospitalisation",
        triggerOn: "2026-12-01",
        guarantee,
        delayClause: "Déclarer le sinistre dans les 30 jours",
      },
      "owner",
      TODAY,
    );
    expect(deadlineOn).toBe("2026-12-31");
    const reminder = (await task(await reminderOf(id)))!;
    expect(reminder).toEqual({ title: REMINDER_TITLES.prepare, due_on: "2026-12-24", notes: null, archived: false });
    const [claim] = await listClaims(db.pool, keyring, employment);
    expect(claim).toMatchObject({
      status: "to_prepare",
      reminderOn: "2026-12-24",
      proofs: [
        { text: "Facture d'hospitalisation", done: false },
        { text: "Formulaire de déclaration signé", done: false },
      ],
    });
    const dump = JSON.stringify([
      (await db.pool.query(`SELECT * FROM coverage_claims`)).rows,
      (await db.pool.query(`SELECT payload FROM events WHERE type = 'document.claim_changed'`)).rows,
    ]);
    expect(dump).not.toMatch(/hospitalisation|plafond|2026-12-01|Facture/i);
    expect(await n("mail_outbox")).toBe(0);

    await setClaimProof(db.pool, keyring, { id, index: 0, done: true }, "owner");
    expect((await listClaims(db.pool, keyring, employment))[0]!.proofs[0]!.done).toBe(true);

    // Pas de remboursement sans envoi ; « envoyé » ferme le rappel.
    await expect(setClaimStatus(db.pool, keyring, { id, status: "reimbursed" }, "owner", TODAY)).rejects.toThrow(/pas possible/);
    const before = await reminderOf(id);
    await setClaimStatus(db.pool, keyring, { id, status: "sent", on: TODAY }, "owner", TODAY);
    expect((await task(before))!.archived).toBe(true);
    expect(await reminderOf(id)).toBeNull();
    // Complément demandé avec une date : un nouveau rappel, neutre lui aussi.
    await setClaimStatus(db.pool, keyring, { id, status: "info_requested", complementDueOn: "2027-01-15" }, "owner", TODAY);
    expect(await task(await reminderOf(id))).toMatchObject({ title: REMINDER_TITLES.complement, due_on: "2027-01-08" });
    await setClaimStatus(db.pool, keyring, { id, status: "sent" }, "owner", TODAY);
    await setClaimStatus(db.pool, keyring, { id, status: "reimbursed", amount: 1234.5 }, "owner", TODAY);
    expect((await listClaims(db.pool, keyring, employment))[0]).toMatchObject({
      status: "reimbursed",
      amountCents: 123450,
      reminderOn: null,
    });
  });

  it("échéance inconnue : sans clause vérifiée, pas de date ni de rappel ; une clause non vérifiée est refusée", async () => {
    const { id, deadlineOn } = await createClaim(
      db.pool,
      keyring,
      { coverageDocumentId: employment, triggerKind: "consultation", triggerOn: "2026-12-05", guarantee: "Soins ambulatoires liés : 80 %" },
      "owner",
      TODAY,
    );
    expect(deadlineOn).toBeNull();
    expect(await reminderOf(id)).toBeNull();
    await expect(
      createClaim(
        db.pool,
        keyring,
        {
          coverageDocumentId: employment,
          triggerKind: "autre",
          triggerOn: "2026-12-06",
          guarantee,
          delayClause: "dans les 10 jours (inventé)",
        },
        "owner",
        TODAY,
      ),
    ).rejects.toThrow(/ligne vérifiée/);
    await expect(
      createClaim(
        db.pool,
        keyring,
        { coverageDocumentId: employment, triggerKind: "autre", triggerOn: "2026-12-06", guarantee: "Lunettes (non couvert)" },
        "owner",
        TODAY,
      ),
    ).rejects.toThrow(/garantie vérifiée/);
    await expect(
      createClaim(
        db.pool,
        keyring,
        { coverageDocumentId: employment, triggerKind: "autre", triggerOn: "2027-01-06", guarantee },
        "owner",
        TODAY,
      ),
    ).rejects.toThrow(/futur/);
  });

  it("doublon : même garantie, même date, refusé", async () => {
    await expect(
      createClaim(
        db.pool,
        keyring,
        { coverageDocumentId: employment, triggerKind: "hospitalisation", triggerOn: "2026-12-01", guarantee },
        "owner",
        TODAY,
      ),
    ).rejects.toThrow(/existe déjà/);
  });

  it("rappel annulé : la tâche se ferme et aucun changement ne la recrée ; rétabli, il revient", async () => {
    const { id } = await createClaim(
      db.pool,
      keyring,
      {
        coverageDocumentId: employment,
        triggerKind: "hospitalisation",
        triggerOn: "2026-12-10",
        guarantee,
        delayClause: "Envoyer les pièces au plus tard 2 mois après la sortie",
      },
      "owner",
      TODAY,
    );
    const first = await reminderOf(id);
    expect((await task(first))!.due_on).toBe("2027-02-03");
    await setClaimReminder(db.pool, keyring, { id, cancelled: true }, "owner", TODAY);
    expect((await task(first))!.archived).toBe(true);
    expect(await reminderOf(id)).toBeNull();
    await setClaimStatus(db.pool, keyring, { id, status: "sent" }, "owner", TODAY);
    await setClaimStatus(db.pool, keyring, { id, status: "to_prepare" }, "owner", TODAY);
    expect(await reminderOf(id)).toBeNull();
    await setClaimReminder(db.pool, keyring, { id, cancelled: false }, "owner", TODAY);
    expect(await task(await reminderOf(id))).toMatchObject({ due_on: "2027-02-03", archived: false });
    const last = await reminderOf(id);
    await deleteClaim(db.pool, id, "owner");
    expect((await task(last))!.archived).toBe(true);
  });
});

describe("changement de contrat", () => {
  it("le nouveau contrat remplace l'ancien avec l'accord d'Alex ; les demandes de l'ancien restent suivies", async () => {
    const next = await store("Avenant au contrat de travail 2028", [
      ["Contrat de travail (nouvelle fonction, document fictif)", "Employeur : Exemple SA. Travailleur : Personne Fictive."],
      ["Le travailleur reste affilié à l'assurance groupe hospitalisation, conditions en annexe 3."],
    ]);
    expect((await getHint(db.pool, keyring, next))!.status).toBe("proposed");
    await acceptHint(db.pool, keyring, next, "owner");
    await linkAnnex(db.pool, { documentId: next, annexDocumentId: annex }, "owner");
    await expect(activateCoverage(db.pool, keyring, { documentId: next }, "owner")).rejects.toThrow(/confirme que ce contrat la remplace/);
    expect(await activateCoverage(db.pool, keyring, { documentId: next, replaceOther: true }, "owner")).toEqual({
      activated: true,
      ended: [employment],
    });
    expect((await getCoverage(db.pool, keyring, employment))!.activation).toBe("ended");

    const old = await listClaims(db.pool, keyring, employment);
    expect(old.length).toBeGreaterThan(0);
    const open = old.find((c) => c.status === "to_prepare")!;
    await setClaimStatus(db.pool, keyring, { id: open.id, status: "sent" }, "owner", TODAY);
    await expect(
      createClaim(
        db.pool,
        keyring,
        { coverageDocumentId: employment, triggerKind: "autre", triggerOn: "2026-12-15", guarantee: "Soins ambulatoires liés : 80 %" },
        "owner",
        TODAY,
      ),
    ).rejects.toThrow(/terminée/);
    expect(
      (
        await createClaim(
          db.pool,
          keyring,
          { coverageDocumentId: next, triggerKind: "autre", triggerOn: "2026-12-15", guarantee: "Soins ambulatoires liés : 80 %" },
          "owner",
          TODAY,
        )
      ).deadlineOn,
    ).toBeNull();
  });
});

describe("droits", () => {
  it("toutes les actions demandent une connexion récente et sont fermées aux agents", () => {
    for (const name of [
      "documents.coverage.hint.accept",
      "documents.coverage.hint.dismiss",
      "documents.coverage.annex_task",
      "documents.coverage.annex",
      "documents.coverage.activate",
      "documents.claim.create",
      "documents.claim.status",
      "documents.claim.proof",
      "documents.claim.reminder",
      "documents.claim.delete",
    ] as const) {
      expect(getAction(name)).toMatchObject({ module: "documents", agents: "forbidden", recentAuth: true });
    }
  });
});
