/**
 * Ce que SYLAS attend d'Actual Budget (ADR 0026), quel que soit le moyen de
 * l'atteindre : le worker passe par l'API officielle (@actual-app/api,
 * src/connectors/actual/api.ts), les tests par un faux.
 *
 * Actual reste la source des budgets : comptes, catégories, montants,
 * règles et synchro bancaire. SYLAS lit tout, et n'écrit qu'une chose : la
 * catégorie d'une transaction (setCategory), après un choix d'Alex ou quand
 * Claude est sûr (ADR 0027).
 */
export type ActualAccount = {
  id: string;
  name: string;
  offBudget: boolean;
  closed: boolean;
  /** Solde en centimes. */
  balance: number;
  /** Fournisseur de la synchro bancaire réglée dans Actual (enablebanking…), null sinon. */
  bankSyncSource: string | null;
  /** État de cette synchro selon Actual (ok, reauth-required…). */
  bankSyncStatus: string | null;
  lastBankSyncAt: Date | null;
};

export type ActualCategory = {
  id: string;
  name: string;
  groupName: string;
  isIncome: boolean;
  hidden: boolean;
};

/** Une ligne catégorisable : transaction simple, ou part d'une transaction ventilée. */
export type ActualTransaction = {
  id: string;
  accountId: string;
  parentId: string | null;
  date: string;
  /** Centimes : négatif pour une dépense. */
  amount: number;
  payee: string | null;
  importedPayee: string | null;
  notes: string | null;
  categoryId: string | null;
  transfer: boolean;
  startingBalance: boolean;
  cleared: boolean;
  reconciled: boolean;
};

export type ActualBudgetCategoryMonth = { categoryId: string; budgeted: number; spent: number; balance: number };

export type ActualBankSyncResult = {
  newTransactions: number;
  /** Comptes dont la synchro a échoué, avec la raison donnée par Actual (jamais de donnée bancaire). */
  errors: { accountId: string | null; code: string; message: string }[];
};

/** Un budget ouvert : toutes les opérations se font dans le même passage (l'API d'Actual n'en ouvre qu'un à la fois). */
export type ActualBudgetSession = {
  /** Version du serveur d'Actual (doit être celle de l'API : sinon un budget mis à jour par l'un ne se lit plus chez l'autre). */
  serverVersion(): Promise<string | null>;
  bankSync(): Promise<ActualBankSyncResult>;
  accounts(): Promise<ActualAccount[]>;
  categories(): Promise<ActualCategory[]>;
  /** Toutes les lignes catégorisables d'un compte. */
  transactions(accountId: string): Promise<ActualTransaction[]>;
  /** Catégorie actuelle d'une transaction (undefined : elle n'existe plus). */
  currentCategory(transactionId: string): Promise<string | null | undefined>;
  setCategory(transactionId: string, categoryId: string | null): Promise<void>;
  budgetMonth(month: string): Promise<ActualBudgetCategoryMonth[]>;
  /** Envoie les changements au serveur d'Actual. */
  sync(): Promise<void>;
};

export type ActualRemote = {
  /** Ouvre le budget (repris du cache ou téléchargé), passe la main à `work`, puis le referme. */
  withBudget<T>(syncId: string, work: (budget: ActualBudgetSession) => Promise<T>): Promise<T>;
};

/** Actual refuse le mot de passe du serveur : le connecteur passe « à réautoriser ». */
export class ActualAuthError extends Error {
  constructor(message = "Actual refuse le mot de passe : retape-le dans Réglages › Finances") {
    super(message);
    this.name = "ActualAuthError";
  }
}

/** Le budget suivi n'existe plus sur le serveur d'Actual (supprimé, ou serveur remplacé). */
export class ActualBudgetMissingError extends Error {
  constructor(message = "ce budget n'existe plus dans Actual : choisis-le à nouveau dans Réglages › Finances") {
    super(message);
    this.name = "ActualBudgetMissingError";
  }
}
