import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import {
  ActualAuthError,
  type ActualAccount,
  type ActualBankSyncResult,
  type ActualBudgetCategoryMonth,
  type ActualBudgetSession,
  type ActualCategory,
  type ActualRemote,
  type ActualTransaction,
} from "../../src/domains/finances/remote";

/**
 * Faux Actual Budget pour les tests (données fictives seulement).
 *
 * - `FakeActualBudget` : un budget en mémoire, vu par le port ActualRemote du
 *   domaine (lecture, catégories, synchro bancaire, version), avec un journal
 *   des appels et des pannes à la demande ;
 * - `FakeActualServer` : l'API HTTP du serveur utilisée au branchement
 *   (/info, /account/login, /sync/list-user-files, /account/logout).
 *
 * Le vrai serveur et la vraie API sont éprouvés à part (actual.integration.ts).
 */
export class FakeActualBudget {
  serverVersion: string | null = "26.12.0";
  accounts: ActualAccount[] = [];
  categories: ActualCategory[] = [];
  transactions: ActualTransaction[] = [];
  months = new Map<string, ActualBudgetCategoryMonth[]>();
  /** Prochaine réponse de la synchro bancaire (puis remise à zéro). */
  nextBankSync: ActualBankSyncResult = { newTransactions: 0, errors: [] };
  /** Transactions ajoutées par la prochaine synchro bancaire. */
  bankTransactions: ActualTransaction[] = [];
  calls: string[] = [];
  /** Panne à la prochaine ouverture : mot de passe refusé, ou Actual injoignable. */
  failNext: "auth" | "down" | null = null;
  opened = 0;

  account(input: Partial<ActualAccount> & { id: string; name: string }): this {
    this.accounts.push({
      offBudget: false,
      closed: false,
      balance: 0,
      bankSyncSource: null,
      bankSyncStatus: null,
      lastBankSyncAt: null,
      ...input,
    });
    return this;
  }

  category(id: string, name: string, groupName = "Quotidien", isIncome = false): this {
    this.categories.push({ id, name, groupName, isIncome, hidden: false });
    return this;
  }

  transaction(input: Partial<ActualTransaction> & { id: string; accountId: string; date: string; amount: number }): ActualTransaction {
    const tx: ActualTransaction = {
      parentId: null,
      payee: null,
      importedPayee: null,
      notes: null,
      categoryId: null,
      transfer: false,
      startingBalance: false,
      cleared: true,
      reconciled: false,
      ...input,
    };
    this.transactions.push(tx);
    return tx;
  }

  find(id: string): ActualTransaction | undefined {
    return this.transactions.find((t) => t.id === id);
  }

  remote(): ActualRemote {
    return {
      withBudget: async (_syncId, work) => {
        this.opened++;
        const failure = this.failNext;
        this.failNext = null;
        if (failure === "auth") throw new ActualAuthError();
        if (failure === "down") throw new Error("Actual ne répond pas : vérifie que le profil « finances » est démarré sur le NAS");
        return work(this.session());
      },
    };
  }

  private session(): ActualBudgetSession {
    return {
      serverVersion: async () => this.serverVersion,
      bankSync: async () => {
        this.calls.push("bankSync");
        const result = this.nextBankSync;
        this.nextBankSync = { newTransactions: 0, errors: [] };
        this.transactions.push(...this.bankTransactions);
        this.bankTransactions = [];
        return result;
      },
      accounts: async () => this.accounts.map((a) => ({ ...a })),
      categories: async () => this.categories.map((c) => ({ ...c })),
      transactions: async (accountId) => this.transactions.filter((t) => t.accountId === accountId).map((t) => ({ ...t })),
      currentCategory: async (id) => {
        const tx = this.find(id);
        return tx ? tx.categoryId : undefined;
      },
      setCategory: async (id, categoryId) => {
        this.calls.push(`setCategory:${id}:${categoryId ?? "∅"}`);
        const tx = this.find(id);
        if (tx) tx.categoryId = categoryId;
      },
      budgetMonth: async (month) => {
        const lines = this.months.get(month);
        if (!lines) throw new Error("mois hors du budget");
        return lines.map((l) => ({ ...l }));
      },
      sync: async () => {
        this.calls.push("sync");
      },
    };
  }
}

export const FAKE_ACTUAL_PASSWORD = "mot-de-passe-actual-essai";

/** API HTTP du serveur d'Actual, pour le branchement depuis Réglages › Finances. */
export class FakeActualServer {
  url = "";
  version = "26.12.0";
  bootstrapped = true;
  budgets: { groupId: string; name: string; encryptKeyId: string | null; deleted: number }[] = [];
  readonly tokens = new Set<string>();
  readonly loggedOut: string[] = [];
  private server: Server | null = null;
  private next = 1;

  async start(port = 0): Promise<this> {
    this.server = createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on("data", (c: Buffer) => chunks.push(c));
      req.on("end", () => {
        const body = chunks.length ? (JSON.parse(Buffer.concat(chunks).toString("utf8")) as Record<string, unknown>) : {};
        const send = (status: number, payload: unknown) => {
          res.writeHead(status, { "content-type": "application/json" });
          res.end(JSON.stringify(payload));
        };
        if (req.method === "GET" && req.url === "/info")
          return send(200, { build: { name: "@actual-app/sync-server", version: this.version } });
        if (req.method === "POST" && req.url === "/account/login") {
          if (!this.bootstrapped) return send(400, { status: "error", reason: "not-bootstrapped" });
          if (body.password !== FAKE_ACTUAL_PASSWORD) return send(400, { status: "error", reason: "invalid-password" });
          const token = `jeton-${this.next++}`;
          this.tokens.add(token);
          return send(200, { status: "ok", data: { token } });
        }
        if (req.method === "POST" && req.url === "/account/logout") {
          this.tokens.delete(String(body.token));
          this.loggedOut.push(String(body.token));
          return send(200, { status: "ok", data: {} });
        }
        if (req.method === "GET" && req.url === "/sync/list-user-files") {
          if (!this.tokens.has(String(req.headers["x-actual-token"]))) return send(403, { status: "error", reason: "unauthorized" });
          return send(200, { status: "ok", data: this.budgets.map((b) => ({ ...b, fileId: `file-${b.groupId}` })) });
        }
        send(404, { status: "error", reason: "not-found" });
      });
    });
    await new Promise<void>((resolve) => this.server!.listen(port, "127.0.0.1", resolve));
    this.url = `http://127.0.0.1:${(this.server!.address() as AddressInfo).port}`;
    return this;
  }

  async stop(): Promise<void> {
    await new Promise<void>((resolve) => this.server?.close(() => resolve()));
  }
}
