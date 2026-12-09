import { spawn, type ChildProcess } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import * as actual from "@actual-app/api";
import { generateKey, parseKeyring } from "@/lib/crypto/field-encryption";
import { withTransaction } from "@/lib/db";
import { createActualRemote } from "@/connectors/actual/api";
import { inspectActualServer } from "@/connectors/actual/server";
import { actualConnectorId, followActualBudgets } from "@/connectors/finance-accounts";
import { pushBudget, setTransactionCategory } from "@/domains/finances/categories";
import { ActualAuthError, ActualBudgetMissingError } from "@/domains/finances/remote";
import { pullBudget } from "@/domains/finances/sync";
import { createTestDatabase, type TestDatabase } from "../support/database";

/**
 * L'adaptateur de l'API officielle d'Actual (@actual-app/api) contre un VRAI
 * serveur Actual (@actual-app/sync-server, même version que l'image du NAS :
 * tests/unit/deploy-images.test.ts). Vérifie ce qu'un faux ne prouve pas :
 * connexion HTTP, téléchargement du budget, comptes, catégories, ventilations,
 * écriture d'une catégorie relue depuis le serveur, erreurs traduites.
 */
const serverBin = fileURLToPath(new URL("../../node_modules/@actual-app/sync-server/build/bin/actual-server.js", import.meta.url));
const available = existsSync(serverBin);
const PASSWORD = "mot-de-passe-actual-essai";
const load = () => Promise.resolve(actual);

async function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const probe = createServer();
    probe.once("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const port = (probe.address() as { port: number }).port;
      probe.close(() => resolve(port));
    });
  });
}

describe.skipIf(!available)("Actual Budget réel (serveur de synchronisation)", () => {
  let root: string;
  let server: ChildProcess;
  let url: string;
  let syncId: string;
  let db: TestDatabase;
  const keyring = parseKeyring(`test:${generateKey()}`);

  beforeAll(async () => {
    root = mkdtempSync(join(tmpdir(), "sylas-actual-"));
    for (const dir of ["data", "server-files", "user-files", "budget"]) mkdirSync(join(root, dir));
    const port = await freePort();
    url = `http://127.0.0.1:${port}`;
    server = spawn(process.execPath, [serverBin], {
      env: {
        ...process.env,
        NODE_ENV: "production",
        ACTUAL_PORT: String(port),
        ACTUAL_HOSTNAME: "127.0.0.1",
        ACTUAL_DATA_DIR: join(root, "data"),
        ACTUAL_SERVER_FILES: join(root, "server-files"),
        ACTUAL_USER_FILES: join(root, "user-files"),
      },
      stdio: "ignore",
    });
    for (let i = 0; i < 150; i++) {
      if (
        await fetch(`${url}/account/needs-bootstrap`).then(
          (r) => r.ok,
          () => false,
        )
      )
        break;
      await new Promise((r) => setTimeout(r, 200));
    }
    // Premier démarrage : le mot de passe, comme Alex le choisit à la première ouverture.
    await fetch(`${url}/account/bootstrap`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ password: PASSWORD }),
    });

    // Le budget, créé comme dans l'application Actual (données fictives).
    await actual.init({ dataDir: join(root, "budget"), serverURL: url, password: PASSWORD, verbose: false });
    await actual.runImport("Perso essai", async () => {
      const group = await actual.createCategoryGroup({ name: "Quotidien", is_income: false });
      const courses = await actual.createCategory({ name: "Courses", group_id: group, is_income: false, hidden: false });
      await actual.createCategory({ name: "Transport", group_id: group, is_income: false, hidden: false });
      const current = await actual.createAccount({ name: "Compte courant", offbudget: false }, 150_000);
      await actual.createAccount({ name: "Placements", offbudget: true }, 1_000_000);
      await actual.addTransactions(current, [
        { date: "2026-11-28", amount: -4250, payee_name: "Delhaize Ixelles", notes: "Courses de la semaine", imported_id: "banque-1" },
        { date: "2026-11-30", amount: -1200, payee_name: "STIB", imported_id: "banque-2" },
        {
          date: "2026-12-01",
          amount: -6000,
          payee_name: "Brico",
          imported_id: "banque-3",
          subtransactions: [
            { amount: -4000, category: courses },
            { amount: -2000, notes: "Ampoules" },
          ],
        },
      ]);
    });
    syncId = (await actual.getBudgets()).find((b) => b.groupId)!.groupId!;
    await actual.shutdown();

    db = await createTestDatabase("actual");
  }, 120_000);

  afterAll(async () => {
    server?.kill();
    await db?.drop();
    if (root) rmSync(root, { recursive: true, force: true });
  });

  it("branche le serveur par son API HTTP : version, budgets, mot de passe refusé", async () => {
    await expect(inspectActualServer({ serverUrl: url, password: "faux" })).rejects.toThrow(/mot de passe refusé/);
    const info = await inspectActualServer({ serverUrl: url, password: PASSWORD });
    expect(info.version).toBe("26.12.0");
    expect(info.budgets).toEqual([{ syncId, name: "Perso essai", encrypted: false }]);
    const followed = await followActualBudgets(
      db.pool,
      keyring,
      { serverUrl: url, password: PASSWORD, budgets: [{ syncId, contextId: "perso" }] },
      "owner",
    );
    expect(followed.followed).toEqual([actualConnectorId(syncId)]);
  });

  it("lit le budget par l'API : comptes, catégories, ventilation, transactions à classer", async () => {
    const connectorId = actualConnectorId(syncId);
    const remote = createActualRemote({ serverUrl: url, password: PASSWORD, cacheDir: join(root, "cache"), load });
    const result = await remote.withBudget(syncId, (budget) =>
      withTransaction(db.pool, (client) => pullBudget(client, budget, { connectorId, contextId: "perso", actor: "system" })),
    );
    // Deux soldes d'ouverture, deux transactions simples, deux parts de la ventilation.
    expect(result).toMatchObject({ created: 6, updated: 0, removed: 0, continueSoon: false });
    const accounts = (await db.pool.query(`SELECT name, off_budget, balance_cents::text FROM finance_accounts ORDER BY position`)).rows;
    expect(accounts).toEqual([
      { name: "Compte courant", off_budget: false, balance_cents: String(150_000 - 4250 - 1200 - 6000) },
      { name: "Placements", off_budget: true, balance_cents: "1000000" },
    ]);
    const categories = (
      await db.pool.query(`SELECT group_name || ' › ' || name AS name FROM finance_categories WHERE NOT is_income ORDER BY position`)
    ).rows;
    expect(categories.map((c) => c.name).sort()).toEqual(["Quotidien › Courses", "Quotidien › Transport"]);
    const parts = (
      await db.pool.query(
        `SELECT amount_cents::text, payee, notes, parent_remote_id IS NOT NULL AS split FROM finance_transactions WHERE payee = 'Brico' ORDER BY finance_transactions.amount_cents`,
      )
    ).rows;
    expect(parts).toEqual([
      { amount_cents: "-4000", payee: "Brico", notes: null, split: true },
      { amount_cents: "-2000", payee: "Brico", notes: "Ampoules", split: true },
    ]);
    const toClassify = (
      await db.pool.query(
        `SELECT payee FROM finance_transactions WHERE category_remote_id IS NULL AND NOT starting_balance ORDER BY payee, amount_cents`,
      )
    ).rows;
    expect(toClassify.map((r) => r.payee)).toEqual(["Brico", "Delhaize Ixelles", "STIB"]);
  });

  it("écrit une catégorie dans Actual : relue depuis le serveur par une autre copie", async () => {
    const connectorId = actualConnectorId(syncId);
    const remote = createActualRemote({ serverUrl: url, password: PASSWORD, cacheDir: join(root, "cache"), load });
    const delhaize = (
      await db.pool.query<{ item_id: string; remote_id: string }>(
        `SELECT item_id, remote_id FROM finance_transactions WHERE payee = 'Delhaize Ixelles'`,
      )
    ).rows[0]!;
    const courses = (await db.pool.query<{ remote_id: string }>(`SELECT remote_id FROM finance_categories WHERE name = 'Courses'`)).rows[0]!
      .remote_id;
    await db.pool.query(`UPDATE finance_settings SET bank_sync_hours = 0`);
    await setTransactionCategory(db.pool, delhaize.item_id, courses, "alex", "owner");
    expect(await pushBudget(db.pool, remote, { connectorId, syncId, budgetName: "Perso essai", actor: "system" })).toEqual({
      pushed: 1,
      conflicts: 0,
    });

    const other = createActualRemote({ serverUrl: url, password: PASSWORD, cacheDir: join(root, "autre-copie"), load });
    expect(await other.withBudget(syncId, (budget) => budget.currentCategory(delhaize.remote_id))).toBe(courses);
  });

  it("traduit les erreurs : mot de passe refusé, budget inconnu ; une opération à la fois", async () => {
    const wrong = createActualRemote({ serverUrl: url, password: "faux", cacheDir: join(root, "cache"), load });
    await expect(wrong.withBudget(syncId, async () => 1)).rejects.toBeInstanceOf(ActualAuthError);
    const remote = createActualRemote({ serverUrl: url, password: PASSWORD, cacheDir: join(root, "cache"), load });
    await expect(remote.withBudget("00000000-0000-0000-0000-000000000000", async () => 1)).rejects.toBeInstanceOf(ActualBudgetMissingError);
    // Deux passages lancés ensemble s'enchaînent sans se croiser (l'API n'ouvre qu'un budget à la fois).
    const order: string[] = [];
    await Promise.all([
      remote.withBudget(syncId, async (budget) => {
        order.push("a:début");
        await budget.accounts();
        order.push("a:fin");
      }),
      remote.withBudget(syncId, async (budget) => {
        order.push("b:début");
        await budget.categories();
        order.push("b:fin");
      }),
    ]);
    expect(order).toEqual(["a:début", "a:fin", "b:début", "b:fin"]);
    expect(await remote.withBudget(syncId, (budget) => budget.serverVersion())).toBe("26.12.0");
  });
});
