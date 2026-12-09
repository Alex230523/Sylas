import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { generateKey, parseKeyring } from "@/lib/crypto/field-encryption";
import { getItem } from "@/lib/items/items";
import { localDate } from "@/lib/time";
import { createLogger } from "@/lib/logger";
import { listNotifications } from "@/lib/notifications/notifications";
import { actualBudgetConnector } from "@/connectors/actual-budget";
import {
  actualConnectorId,
  followActualBudgets,
  inspectActual,
  setAccountConsent,
  setBudgetContext,
  updateActualPassword,
} from "@/connectors/finance-accounts";
import { runConnectorPush, runConnectorSync } from "@/connectors/runner";
import { getConnector } from "@/connectors/store";
import { acceptSuggestion, setTransactionCategory, undoAutoCategory } from "@/domains/finances/categories";
import { updateFinanceSettings } from "@/domains/finances/settings";
import { addMonths } from "@/domains/finances/format";
import { budgetHistory } from "@/domains/finances/overview";
import { createTestDatabase, type TestDatabase } from "../support/database";
import { FAKE_ACTUAL_PASSWORD, FakeActualBudget, FakeActualServer } from "../support/fake-actual";

/**
 * Module Finances du lot 4 (ADR 0026) contre un faux Actual : branchement,
 * lecture d'un budget, catégories écrites dans Actual (et conflits), synchro
 * bancaire à l'heure, consentements. La vraie API et le vrai serveur
 * d'Actual sont éprouvés dans actual.integration.ts.
 */
let db: TestDatabase;
let server: FakeActualServer;
const keyring = parseKeyring(`test:${generateKey()}`);
const logger = createLogger("error", {}, () => {});
const budget = new FakeActualBudget();
/**
 * Horloge des tests : une heure après l'heure réelle, puis avancée à la main.
 * Une écriture mise en boîte d'envoi est due dès l'heure de la base (now()) :
 * une horloge restée derrière (figée au démarrage, ou à une date fixe) la
 * rendrait « pas encore due ».
 */
let clock = new Date(Date.now() + 3_600_000);
const MONTH = localDate(clock).slice(0, 7);
const definition = actualBudgetConnector(
  () => budget.remote(),
  () => clock,
);
const SYNC_ID = "6f1c0d2e-perso-0000-0000-000000000001";
const connectorId = actualConnectorId(SYNC_ID);

async function sync() {
  return runConnectorSync(db.pool, keyring, (await getConnector(db.pool, connectorId))!, definition, logger, "manual");
}
async function push() {
  return runConnectorPush(db.pool, keyring, (await getConnector(db.pool, connectorId))!, definition, logger);
}
async function tx(remoteId: string) {
  return (
    await db.pool.query<{
      item_id: string;
      category_remote_id: string | null;
      category_source: string | null;
      suggestion_status: string | null;
      amount_cents: string;
      transfer: boolean;
    }>(
      `SELECT item_id, category_remote_id, category_source, suggestion_status, amount_cents::text, transfer
         FROM finance_transactions WHERE connector_id = $1 AND remote_id = $2`,
      [connectorId, remoteId],
    )
  ).rows[0];
}

beforeAll(async () => {
  db = await createTestDatabase("finances");
  server = await new FakeActualServer().start();
  server.budgets = [
    { groupId: SYNC_ID, name: "Perso", encryptKeyId: null, deleted: 0 },
    { groupId: "7a2b-tigerstorm", name: "Tigerstorm", encryptKeyId: "cle-1", deleted: 0 },
    { groupId: "8c3d-ancien", name: "Ancien budget", encryptKeyId: null, deleted: 1 },
  ];
  budget
    .account({ id: "compte-courant", name: "Compte courant", balance: 145_000, bankSyncSource: "enablebanking", bankSyncStatus: "ok" })
    .account({ id: "epargne", name: "Épargne", balance: 500_000 })
    .account({ id: "placements", name: "Placements", offBudget: true, balance: 1_200_000 })
    .category("cat-courses", "Courses")
    .category("cat-transport", "Transport")
    .category("cat-salaire", "Salaire", "Revenus", true);
  budget.transaction({
    id: "t-delhaize",
    accountId: "compte-courant",
    date: "2026-11-28",
    amount: -4250,
    payee: "Delhaize",
    importedPayee: "DELHAIZE IXELLES 1050",
  });
  budget.transaction({
    id: "t-stib",
    accountId: "compte-courant",
    date: "2026-11-30",
    amount: -1200,
    payee: "STIB",
    categoryId: "cat-transport",
  });
  budget.transaction({ id: "t-virement", accountId: "compte-courant", date: "2026-11-30", amount: -20_000, transfer: true });
  budget.transaction({ id: "t-virement-2", accountId: "epargne", date: "2026-11-30", amount: 20_000, transfer: true });
  budget.transaction({
    id: "t-ouverture",
    accountId: "epargne",
    date: "2026-01-01",
    amount: 480_000,
    startingBalance: true,
    categoryId: "cat-salaire",
  });
  budget.months.set(MONTH, [{ categoryId: "cat-courses", budgeted: 40_000, spent: -4250, balance: 35_750 }]);
});

afterAll(async () => {
  await server?.stop();
  await db?.drop();
});

describe("branchement", () => {
  it("essaie le mot de passe, liste les budgets (sans ceux supprimés) et ferme sa session", async () => {
    await expect(inspectActual(db.pool, { serverUrl: server.url, password: "faux" })).rejects.toThrow(/mot de passe refusé/);
    server.bootstrapped = false;
    await expect(inspectActual(db.pool, { serverUrl: server.url, password: FAKE_ACTUAL_PASSWORD })).rejects.toThrow(/première fois/);
    server.bootstrapped = true;
    const info = await inspectActual(db.pool, { serverUrl: server.url, password: FAKE_ACTUAL_PASSWORD });
    expect(info).toMatchObject({ version: "26.12.0", apiVersion: "26.12.0" });
    expect(info.budgets).toEqual([
      { syncId: SYNC_ID, name: "Perso", encrypted: false, connectorId: null, contextId: null },
      { syncId: "7a2b-tigerstorm", name: "Tigerstorm", encrypted: true, connectorId: null, contextId: null },
    ]);
    expect(server.tokens.size).toBe(0);
    await expect(inspectActual(db.pool, { serverUrl: "http://127.0.0.1:1", password: FAKE_ACTUAL_PASSWORD })).rejects.toThrow(
      /ne répond pas/,
    );
    await expect(inspectActual(db.pool, { serverUrl: "ftp://actual", password: "x" })).rejects.toThrow();
  });

  it("suit un budget avec son entité ; un budget chiffré demande son mot de passe de chiffrement", async () => {
    await expect(
      followActualBudgets(
        db.pool,
        keyring,
        { serverUrl: server.url, password: FAKE_ACTUAL_PASSWORD, budgets: [{ syncId: "7a2b-tigerstorm", contextId: "tigerstorm" }] },
        "owner",
      ),
    ).rejects.toThrow(/chiffré/);
    const result = await followActualBudgets(
      db.pool,
      keyring,
      {
        serverUrl: server.url,
        publicUrl: "https://sylas.example.test:8020",
        password: FAKE_ACTUAL_PASSWORD,
        budgets: [{ syncId: SYNC_ID, contextId: "perso" }],
      },
      "owner",
    );
    expect(result.followed).toEqual([connectorId]);
    const connector = (await getConnector(db.pool, connectorId))!;
    expect(connector).toMatchObject({ kind: "actual-budget", enabled: true, context_id: "perso", label: "Actual · Perso" });
    expect(JSON.stringify(connector)).not.toContain(FAKE_ACTUAL_PASSWORD);
    const again = await inspectActual(db.pool, { serverUrl: server.url, password: FAKE_ACTUAL_PASSWORD });
    expect(again.budgets[0]).toMatchObject({ connectorId, contextId: "perso" });
  });
});

describe("lecture d'un budget", () => {
  it("range comptes, catégories, transactions (éléments du contexte de l'entité) et budget du mois", async () => {
    expect(await sync()).toMatchObject({ status: "ok", created: 5 });
    const delhaize = (await tx("t-delhaize"))!;
    expect(delhaize).toMatchObject({ category_remote_id: null, category_source: null, amount_cents: "-4250" });
    const item = (await getItem(db.pool, delhaize.item_id))!;
    expect(item).toMatchObject({ kind: "transaction", title: "Delhaize", context_id: "perso", source: "actual" });
    expect(item.summary).toContain("Compte courant");
    expect(await tx("t-stib")).toMatchObject({ category_remote_id: "cat-transport", category_source: "actual" });
    expect(await tx("t-virement")).toMatchObject({ transfer: true });
    const accounts = (await db.pool.query(`SELECT remote_id, balance_cents::text, off_budget FROM finance_accounts ORDER BY position`))
      .rows;
    expect(accounts).toEqual([
      { remote_id: "compte-courant", balance_cents: "145000", off_budget: false },
      { remote_id: "epargne", balance_cents: "500000", off_budget: false },
      { remote_id: "placements", balance_cents: "1200000", off_budget: true },
    ]);
    const months = (await db.pool.query(`SELECT month::text, category_remote_id, budgeted_cents::text FROM finance_budget_months`)).rows;
    expect(months).toEqual([{ month: `${MONTH}-01`, category_remote_id: "cat-courses", budgeted_cents: "40000" }]);
    // Rejouer ne change rien.
    expect(await sync()).toMatchObject({ status: "ok", created: 0, updated: 0 });
  });

  it("remplit d'un coup les douze derniers mois d'un budget suivi depuis peu, puis garde la photo de chaque mois passé", async () => {
    const month = (delta: number) => addMonths(`${MONTH}-01`, delta).slice(0, 7);
    budget.months.set(month(-3), [{ categoryId: "cat-courses", budgeted: 40_000, spent: -52_000, balance: -12_000 }]);
    budget.months.set(month(-11), [{ categoryId: "cat-transport", budgeted: 5000, spent: -1200, balance: 3800 }]);
    budget.months.set(month(-13), [{ categoryId: "cat-transport", budgeted: 5000, spent: -9900, balance: -4900 }]);
    await sync();
    const history = await budgetHistory(db.pool, [connectorId], localDate(clock));
    expect(history.months).toHaveLength(12);
    expect(history.months[0]).toBe(`${month(-11)}-01`);
    const courses = history.rows.find((r) => r.name === "Courses")!;
    expect(courses.cells[8]).toEqual({ spentCents: 52_000, budgetedCents: 40_000, overspent: true });
    expect(courses.cells[11]).toEqual({ spentCents: 4250, budgetedCents: 40_000, overspent: false });
    expect(courses.cells[7]).toBeNull();
    const transport = history.rows.find((r) => r.name === "Transport")!;
    // Le mois −13 est hors de la période : seul le mois −11 compte.
    expect(transport.cells.filter((c) => c !== null)).toEqual([{ spentCents: 1200, budgetedCents: 5000, overspent: false }]);
    expect(history.totals[11]).toEqual({ spentCents: 4250, budgetedCents: 40_000, overspent: false });

    // Un mois passé n'est plus relu : il garde la photo prise quand il était le mois précédent.
    budget.months.set(month(-3), [{ categoryId: "cat-courses", budgeted: 40_000, spent: -1000, balance: 39_000 }]);
    await sync();
    const again = await budgetHistory(db.pool, [connectorId], localDate(clock));
    expect(again.rows.find((r) => r.name === "Courses")!.cells[8]!.spentCents).toBe(52_000);
    for (const delta of [-3, -11, -13]) budget.months.delete(month(delta));
  });

  it("suit ce qu'Alex change dans Actual, et archive ce qui en disparaît", async () => {
    budget.find("t-delhaize")!.categoryId = "cat-courses";
    budget.find("t-stib")!.notes = "Abonnement de décembre";
    const removed = (await tx("t-virement-2"))!;
    budget.transactions = budget.transactions.filter((t) => t.id !== "t-virement-2");
    expect(await sync()).toMatchObject({ status: "ok", created: 0, updated: 3 });
    expect(await tx("t-delhaize")).toMatchObject({ category_remote_id: "cat-courses", category_source: "actual" });
    expect(await tx("t-virement-2")).toBeUndefined();
    expect((await getItem(db.pool, removed.item_id))!.archived_at).not.toBeNull();
  });

  it("range un gros premier import par tranches", async () => {
    for (let i = 0; i < 7; i++) {
      budget.transaction({
        id: `t-lot-${i}`,
        accountId: "epargne",
        date: `2026-10-0${i + 1}`,
        amount: -100 * (i + 1),
        payee: `Commerce ${i}`,
      });
    }
    const small = actualBudgetConnector(
      () => budget.remote(),
      () => clock,
    );
    const connector = (await getConnector(db.pool, connectorId))!;
    // Le domaine plafonne à 500 par passage ; ici on vérifie la reprise avec un plafond bas.
    const { pullBudget } = await import("@/domains/finances/sync");
    const first = await budget.remote().withBudget(SYNC_ID, async (session) => {
      const client = await db.pool.connect();
      try {
        return await pullBudget(client, session, { connectorId, contextId: "perso", actor: "system", maxNew: 4 });
      } finally {
        client.release();
      }
    });
    expect(first).toMatchObject({ created: 4, continueSoon: true });
    expect(await runConnectorSync(db.pool, keyring, connector, small, logger, "manual")).toMatchObject({ status: "ok", created: 3 });
  });
});

describe("catégories écrites dans Actual", () => {
  it("écrit le choix d'Alex après avoir relu Actual, une seule fois", async () => {
    // La synchro bancaire vient d'avoir lieu : ici, seules les catégories partent.
    await db.pool.query(`UPDATE finance_budgets SET bank_sync_requested_at = $1`, [clock]);
    budget.calls = [];
    const stib = (await tx("t-stib"))!;
    await expect(setTransactionCategory(db.pool, stib.item_id, "inconnue", "alex", "owner")).rejects.toThrow(/inconnue/);
    await expect(setTransactionCategory(db.pool, (await tx("t-virement"))!.item_id, "cat-courses", "alex", "owner")).rejects.toThrow(
      /virement/,
    );
    await setTransactionCategory(db.pool, stib.item_id, "cat-courses", "alex", "owner");
    // Visible tout de suite dans SYLAS, même avant l'envoi ; la lecture ne l'écrase pas.
    expect(await tx("t-stib")).toMatchObject({ category_remote_id: "cat-courses", category_source: "alex" });
    await sync();
    expect(await tx("t-stib")).toMatchObject({ category_remote_id: "cat-courses" });
    expect(await push()).toMatchObject({ status: "ok", pushed: 1, conflicts: 0 });
    expect(budget.find("t-stib")!.categoryId).toBe("cat-courses");
    expect(budget.calls).toEqual(["setCategory:t-stib:cat-courses", "sync"]);
    // Rien en attente : Actual n'est plus ouvert.
    const opened = budget.opened;
    expect(await push()).toMatchObject({ pushed: 0 });
    expect(budget.opened).toBe(opened);
  });

  it("conflit : si Alex a changé la catégorie dans Actual entre-temps, Actual gagne", async () => {
    const stib = (await tx("t-stib"))!;
    await setTransactionCategory(db.pool, stib.item_id, "cat-transport", "alex", "owner");
    budget.find("t-stib")!.categoryId = "cat-salaire";
    expect(await push()).toMatchObject({ status: "ok", pushed: 0, conflicts: 1 });
    expect(budget.find("t-stib")!.categoryId).toBe("cat-salaire");
    await sync();
    expect(await tx("t-stib")).toMatchObject({ category_remote_id: "cat-salaire", category_source: "actual" });
  });

  it("un envoi interrompu après l'écriture n'est pas pris pour un conflit", async () => {
    const delhaize = (await tx("t-delhaize"))!;
    await setTransactionCategory(db.pool, delhaize.item_id, "cat-transport", "alex", "owner");
    budget.find("t-delhaize")!.categoryId = "cat-transport";
    expect(await push()).toMatchObject({ pushed: 1, conflicts: 0 });
  });

  it("Actual injoignable : l'écriture attend son prochain essai, sans rien perdre", async () => {
    const delhaize = (await tx("t-delhaize"))!;
    await setTransactionCategory(db.pool, delhaize.item_id, "cat-courses", "alex", "owner");
    budget.failNext = "down";
    expect(await push()).toMatchObject({ status: "error" });
    const row = (
      await db.pool.query(`SELECT status, attempts FROM finance_category_outbox WHERE transaction_item_id = $1 AND status = 'pending'`, [
        delhaize.item_id,
      ])
    ).rows[0];
    expect(row).toEqual({ status: "pending", attempts: 1 });
    clock = new Date(clock.getTime() + 10 * 60_000);
    expect(await push()).toMatchObject({ status: "ok", pushed: 1 });
  });

  it("annule un classement fait par Claude, accepte une proposition", async () => {
    const lot = (await tx("t-lot-0"))!;
    await setTransactionCategory(db.pool, lot.item_id, "cat-courses", "claude", "ai");
    expect(await tx("t-lot-0")).toMatchObject({ category_source: "claude", suggestion_status: "applied" });
    await undoAutoCategory(db.pool, lot.item_id, "owner");
    // Annulée avant l'envoi : plus rien à écrire.
    expect(await tx("t-lot-0")).toMatchObject({ category_remote_id: null, suggestion_status: "rejected" });
    expect(
      (
        await db.pool.query(
          `SELECT count(*)::int AS n FROM finance_category_outbox WHERE transaction_item_id = $1 AND status = 'pending'`,
          [lot.item_id],
        )
      ).rows[0].n,
    ).toBe(0);

    const other = (await tx("t-lot-1"))!;
    await db.pool.query(
      `UPDATE finance_transactions SET suggestion_status = 'proposed', suggested_category_remote_id = 'cat-transport', suggestion_confidence = 0.7, suggested_at = now() WHERE item_id = $1`,
      [other.item_id],
    );
    await acceptSuggestion(db.pool, other.item_id, "owner");
    expect(await tx("t-lot-1")).toMatchObject({
      category_remote_id: "cat-transport",
      category_source: "alex",
      suggestion_status: "accepted",
    });
    expect(await push()).toMatchObject({ pushed: 1 });
  });
});

describe("synchro bancaire et consentements", () => {
  it("demande la synchro bancaire toutes les 8 heures, et prévient d'un échec", async () => {
    budget.calls = [];
    budget.bankTransactions = [
      { ...budget.find("t-delhaize")!, id: "t-banque", date: "2026-12-02", amount: -1999, payee: "Pharmacie", categoryId: null },
    ];
    budget.nextBankSync = { newTransactions: 1, errors: [] };
    await db.pool.query(`UPDATE finance_budgets SET bank_sync_requested_at = NULL`);
    expect(await push()).toMatchObject({ status: "ok" });
    expect(budget.calls).toEqual(["bankSync", "sync"]);
    await sync();
    expect(await tx("t-banque")).toBeDefined();
    // Pas avant l'intervalle…
    budget.calls = [];
    clock = new Date(clock.getTime() + 2 * 3_600_000);
    await push();
    expect(budget.calls).toEqual([]);
    // … puis de nouveau ; un échec est noté et notifié, une fois par jour.
    clock = new Date(clock.getTime() + 7 * 3_600_000);
    budget.nextBankSync = {
      newTransactions: 0,
      errors: [{ accountId: null, code: "ACCOUNT_NEEDS_ATTENTION", message: "La banque demande une nouvelle autorisation" }],
    };
    await push();
    expect(budget.calls).toEqual(["bankSync", "sync"]);
    const state = (await db.pool.query(`SELECT bank_sync_error FROM finance_budgets WHERE connector_id = $1`, [connectorId])).rows[0];
    expect(state.bank_sync_error).toBe("La banque demande une nouvelle autorisation");
    const notes = (await listNotifications(db.pool, { limit: 20 })).filter((n) => n.source === "finances");
    expect(notes.map((n) => n.title)).toContain("Synchro bancaire en échec : Perso");
    // Réglée sur 0 : SYLAS ne la demande plus.
    await updateFinanceSettings(db.pool, { bankSyncHours: 0 }, "owner");
    budget.calls = [];
    clock = new Date(clock.getTime() + 24 * 3_600_000);
    await push();
    expect(budget.calls).toEqual([]);
  });

  it("note la date du consentement : la fin apparaît au centre des connecteurs", async () => {
    await setAccountConsent(db.pool, connectorId, "compte-courant", { consentGivenOn: "2026-11-01", consentDays: 90 }, "owner");
    expect((await getConnector(db.pool, connectorId))!.consent_expires_at?.toISOString().slice(0, 10)).toBe("2027-01-30");
    await sync();
    expect((await getConnector(db.pool, connectorId))!.consent_expires_at?.toISOString().slice(0, 10)).toBe("2027-01-30");
  });

  it("mot de passe refusé : « à réautoriser », puis repart avec le nouveau", async () => {
    budget.failNext = "auth";
    expect(await sync()).toMatchObject({ status: "error" });
    expect((await getConnector(db.pool, connectorId))!.status).toBe("needs_auth");
    await expect(updateActualPassword(db.pool, keyring, { password: "faux" }, "owner")).rejects.toThrow(/refusé/);
    expect(await updateActualPassword(db.pool, keyring, { password: FAKE_ACTUAL_PASSWORD }, "owner")).toEqual({ updated: 1 });
    expect(await sync()).toMatchObject({ status: "ok" });
  });

  it("change l'entité d'un budget : ses transactions suivent", async () => {
    await setBudgetContext(db.pool, connectorId, { contextId: "tigerstorm" }, "owner");
    const item = (await getItem(db.pool, (await tx("t-stib"))!.item_id))!;
    expect(item.context_id).toBe("tigerstorm");
    await setBudgetContext(db.pool, connectorId, { contextId: "perso" }, "owner");
  });
});
