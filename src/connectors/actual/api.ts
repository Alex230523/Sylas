import { mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  ActualAuthError,
  ActualBudgetMissingError,
  type ActualAccount,
  type ActualBudgetSession,
  type ActualCategory,
  type ActualRemote,
  type ActualTransaction,
} from "../../domains/finances/remote";

/**
 * Adaptateur de l'API officielle d'Actual Budget (@actual-app/api, ADR 0026),
 * pour le WORKER seulement : chargée à la demande, elle n'entre jamais dans
 * l'application web.
 *
 * L'API est un singleton de processus (un budget ouvert à la fois) : toute
 * opération passe par une file. La synchro d'un budget et l'envoi des
 * catégories d'un autre s'enchaînent ainsi sans jamais se croiser.
 *
 * Copie de travail des budgets : SYLAS_ACTUAL_CACHE_DIR (en mémoire sur le
 * NAS, voir deploy/compose.yaml), sinon un dossier temporaire du système.
 */
type ActualApi = typeof import("@actual-app/api");

// Nom calculé et commentaires « ignore » : ni Next.js ni son traceur de fichiers
// ne suivent cet import, l'application web n'embarque donc pas l'API (worker seul).
const ACTUAL_API_MODULE = "@actual-app/api";
const loadActualApi = () => import(/* webpackIgnore: true */ /* turbopackIgnore: true */ ACTUAL_API_MODULE) as Promise<ActualApi>;

export type ActualApiOptions = {
  serverUrl: string;
  password: string;
  /** Mot de passe de chiffrement de bout en bout du budget, s'il en a un. */
  encryptionPassword?: string | null;
  cacheDir?: string;
  /** Les tests peuvent fournir l'API (ou une fausse) ; sinon import dynamique. */
  load?: () => Promise<ActualApi>;
};

let queue: Promise<unknown> = Promise.resolve();

/** Exécute `task` seule : la suivante attend la fin de la précédente, réussie ou non. */
function exclusive<T>(task: () => Promise<T>): Promise<T> {
  const run = queue.then(task, task);
  queue = run.catch(() => undefined);
  return run;
}

export function actualCacheDir(env: NodeJS.ProcessEnv = process.env): string {
  return env.SYLAS_ACTUAL_CACHE_DIR || join(tmpdir(), "sylas-actual");
}

type CodedError = Error & { code?: string };

/** Traduit une erreur de l'API en message pour Alex, sans jamais citer un montant ni un libellé. */
function translate(error: unknown): Error {
  const code = (error as CodedError | undefined)?.code ?? "";
  if (code === "invalid-password") return new ActualAuthError();
  if (code === "missing-key" || /decrypt|key/.test(code)) {
    return new ActualAuthError("Actual refuse le mot de passe de chiffrement de ce budget : retape-le dans Réglages › Finances");
  }
  if (code === "budget-not-found") return new ActualBudgetMissingError();
  if (code === "network-failure") return new Error("Actual ne répond pas : vérifie que le profil « finances » est démarré sur le NAS");
  if (code === "out-of-sync-migrations" || code === "out-of-sync-data" || code === "invalid-schema") {
    return new Error("Actual et SYLAS n'ont pas la même version : mets à jour l'un et l'autre ensemble (docs/runbooks/mises-a-jour.md)");
  }
  if (code === "clock-drift") return new Error("l'horloge du NAS et celle d'Actual diffèrent trop : synchro refusée par Actual");
  return new Error(`Actual a refusé l'opération${code ? ` (${code.slice(0, 60)})` : ""}`);
}

const ALL_DATES = ["1900-01-01", "2999-12-31"] as const;

type RawTransaction = {
  id: string;
  account: string;
  date: string;
  amount: number;
  payee?: string | null;
  notes?: string | null;
  category?: string | null;
  imported_payee?: string | null;
  transfer_id?: string | null;
  starting_balance_flag?: boolean;
  cleared?: boolean;
  reconciled?: boolean;
  is_parent?: boolean;
  subtransactions?: RawTransaction[];
};

type AqlResult<T> = { data: T };

function session(api: ActualApi): ActualBudgetSession {
  let payeeNames: Map<string, string> | null = null;
  const payees = async () => {
    payeeNames ??= new Map((await api.getPayees()).map((p) => [p.id, p.name]));
    return payeeNames;
  };
  const toTransaction = (raw: RawTransaction, names: Map<string, string>, parent: RawTransaction | null): ActualTransaction => ({
    id: raw.id,
    accountId: raw.account ?? parent?.account,
    parentId: parent?.id ?? null,
    date: raw.date ?? parent?.date,
    amount: raw.amount,
    payee: (raw.payee ?? parent?.payee) ? (names.get((raw.payee ?? parent?.payee)!) ?? null) : null,
    importedPayee: raw.imported_payee ?? parent?.imported_payee ?? null,
    notes: raw.notes ?? null,
    categoryId: raw.category ?? null,
    transfer: Boolean(raw.transfer_id),
    startingBalance: Boolean(raw.starting_balance_flag),
    cleared: raw.cleared ?? parent?.cleared ?? true,
    reconciled: raw.reconciled ?? parent?.reconciled ?? false,
  });
  return {
    async serverVersion() {
      const result = await api.getServerVersion();
      return "version" in result ? result.version : null;
    },
    async bankSync() {
      try {
        const result = await api.runBankSync();
        return { newTransactions: result.newTransactions.length, errors: [] };
      } catch (error) {
        const code = (error as CodedError).code ?? "bank-sync";
        // Message d'Actual (raison donnée par la banque ou par Enable Banking), raccourci.
        return { newTransactions: 0, errors: [{ accountId: null, code, message: String((error as Error).message ?? "").slice(0, 200) }] };
      }
    },
    async accounts() {
      const rows = (await api.aqlQuery(
        api.q("accounts").select(["id", "name", "offbudget", "closed", "account_sync_source", "last_sync", "bank_sync_status"]),
      )) as AqlResult<
        {
          id: string;
          name: string;
          offbudget: boolean;
          closed: boolean;
          account_sync_source: string | null;
          last_sync: string | null;
          bank_sync_status: string | null;
        }[]
      >;
      const accounts: ActualAccount[] = [];
      for (const row of rows.data) {
        const lastSync = row.last_sync ? Number(row.last_sync) : NaN;
        accounts.push({
          id: row.id,
          name: row.name,
          offBudget: Boolean(row.offbudget),
          closed: Boolean(row.closed),
          balance: await api.getAccountBalance(row.id),
          bankSyncSource: row.account_sync_source || null,
          bankSyncStatus: row.bank_sync_status || null,
          lastBankSyncAt: Number.isFinite(lastSync) ? new Date(lastSync) : null,
        });
      }
      return accounts;
    },
    async categories() {
      const groups = await api.getCategoryGroups();
      const categories: ActualCategory[] = [];
      for (const group of groups) {
        for (const category of group.categories ?? []) {
          categories.push({
            id: category.id,
            name: category.name,
            groupName: group.name,
            isIncome: Boolean(category.is_income ?? group.is_income),
            hidden: Boolean(category.hidden || group.hidden),
          });
        }
      }
      return categories;
    },
    async transactions(accountId) {
      const names = await payees();
      const raws = (await api.getTransactions(accountId, ...ALL_DATES)) as RawTransaction[];
      return raws.flatMap((raw) =>
        raw.is_parent && raw.subtransactions?.length
          ? raw.subtransactions.map((child) => toTransaction(child, names, raw))
          : [toTransaction(raw, names, null)],
      );
    },
    async currentCategory(transactionId) {
      const rows = (await api.aqlQuery(
        api.q("transactions").filter({ id: transactionId }).options({ splits: "all" }).select(["id", "category"]),
      )) as AqlResult<{ id: string; category: string | null }[]>;
      const row = rows.data[0];
      return row ? (row.category ?? null) : undefined;
    },
    async setCategory(transactionId, categoryId) {
      // null retire la catégorie (le type de l'API ne prévoit qu'un identifiant).
      const fields = { category: categoryId } as Parameters<ActualApi["updateTransaction"]>[1];
      await api.updateTransaction(transactionId, fields);
    },
    async budgetMonth(month) {
      const result = await api.getBudgetMonth(month);
      return result.categoryGroups.flatMap((group) =>
        (group.categories ?? []).map((category) => ({
          categoryId: String(category.id),
          budgeted: Number(category.budgeted ?? 0),
          spent: Number(category.spent ?? 0),
          balance: Number(category.balance ?? 0),
        })),
      );
    },
    async sync() {
      await api.sync();
    },
  };
}

export function createActualRemote(options: ActualApiOptions): ActualRemote {
  return {
    withBudget: (syncId, work) =>
      exclusive(async () => {
        const api = await (options.load ?? loadActualApi)();
        const dataDir = options.cacheDir ?? actualCacheDir();
        await mkdir(dataDir, { recursive: true, mode: 0o700 });
        try {
          await api.init({ dataDir, serverURL: options.serverUrl, password: options.password, verbose: false });
        } catch (error) {
          await api.shutdown().catch(() => undefined);
          throw translate(error);
        }
        try {
          try {
            await api.downloadBudget(syncId, options.encryptionPassword ? { password: options.encryptionPassword } : undefined);
          } catch (error) {
            throw translate(error);
          }
          return await work(session(api));
        } finally {
          await api.shutdown().catch(() => undefined);
        }
      }),
  };
}
