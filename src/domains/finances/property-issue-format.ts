/**
 * Problèmes et travaux d'un bien (ADR 0070) : listes de choix et calculs purs.
 */
export const ISSUE_KINDS = {
  panne: "Panne",
  degat: "Dégât (eau, humidité…)",
  sinistre: "Sinistre",
  travaux: "Travaux",
  entretien: "Entretien",
  administratif: "Administratif",
  autre: "Autre",
} as const;
export type IssueKind = keyof typeof ISSUE_KINDS;
export const ISSUE_KIND_IDS = Object.keys(ISSUE_KINDS) as [IssueKind, ...IssueKind[]];

export const ISSUE_STATUSES = { ouvert: "Ouvert", en_cours: "En cours", regle: "Réglé" } as const;
export type IssueStatus = keyof typeof ISSUE_STATUSES;
export const ISSUE_STATUS_IDS = Object.keys(ISSUE_STATUSES) as [IssueStatus, ...IssueStatus[]];

export const ISSUE_PAYERS = {
  moi: "Moi",
  locataire: "Le locataire",
  bailleur: "Le bailleur",
  assurance: "L'assurance",
  copropriete: "La copropriété",
  partage: "Partagé",
} as const;
export type IssuePayer = keyof typeof ISSUE_PAYERS;
export const ISSUE_PAYER_IDS = Object.keys(ISSUE_PAYERS) as [IssuePayer, ...IssuePayer[]];

export type IssueMoney = {
  status: IssueStatus;
  openedOn: string;
  resolvedOn: string | null;
  quoteCents: number | null;
  costCents: number | null;
  payer: IssuePayer | null;
};

/** Le montant à retenir : le coût final s'il est noté, sinon le devis. */
export function issueAmount(issue: Pick<IssueMoney, "quoteCents" | "costCents">): { cents: number; estimated: boolean } | null {
  if (issue.costCents !== null) return { cents: issue.costCents, estimated: false };
  if (issue.quoteCents !== null) return { cents: issue.quoteCents, estimated: true };
  return null;
}

export type IssueTotals = {
  open: number;
  /** À la charge d'Alex sur l'année : coûts finaux des problèmes ouverts ou réglés cette année. */
  mineCents: number;
  /** Devis en attente à sa charge (pas encore de coût final). */
  mineQuotedCents: number;
  /** Payé ou à payer par quelqu'un d'autre (locataire, assurance…) sur l'année. */
  othersCents: number;
};

/**
 * Les problèmes d'une année civile. Un problème compte dans l'année où il a
 * été réglé, sinon dans celle où il a été ouvert. Sans « qui paie », le
 * montant est compté à la charge d'Alex : mieux vaut un coût en trop qu'un
 * coût oublié. « Partagé » compte en entier chez lui, faute de clé de partage.
 */
export function issueTotals(issues: IssueMoney[], year: string): IssueTotals {
  const totals: IssueTotals = { open: 0, mineCents: 0, mineQuotedCents: 0, othersCents: 0 };
  for (const issue of issues) {
    if (issue.status !== "regle") totals.open += 1;
    if ((issue.resolvedOn ?? issue.openedOn).slice(0, 4) !== year) continue;
    const amount = issueAmount(issue);
    if (!amount) continue;
    const mine = issue.payer === null || issue.payer === "moi" || issue.payer === "partage";
    if (!mine) totals.othersCents += amount.cents;
    else if (amount.estimated) totals.mineQuotedCents += amount.cents;
    else totals.mineCents += amount.cents;
  }
  return totals;
}

/** Jours depuis l'ouverture d'un problème pas encore réglé. */
export function issueAgeDays(issue: Pick<IssueMoney, "openedOn">, today: string): number {
  return Math.max(0, Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${issue.openedOn}T00:00:00Z`)) / 86_400_000));
}
