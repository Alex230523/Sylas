/**
 * Atlas : comparer ses souhaits de voyage (pur, lu aussi par le navigateur).
 *
 * Un souhait porte ce qu'Alex en a dit : priorité, saison, année visée, durée,
 * budget, épargne. Rien n'est déduit : une case vide reste vide, et un souhait
 * sans budget se range après ceux qui en ont un, jamais à zéro.
 */
export const WISH_PRIORITIES = [1, 2, 3] as const;
export type WishPriority = (typeof WISH_PRIORITIES)[number];
export const WISH_PRIORITY_LABELS: Record<WishPriority, string> = { 1: "Haute", 2: "Moyenne", 3: "Basse" };

export const WISH_SEASONS = ["spring", "summer", "autumn", "winter"] as const;
export type WishSeason = (typeof WISH_SEASONS)[number];
export const WISH_SEASON_LABELS: Record<WishSeason, string> = { spring: "Printemps", summer: "Été", autumn: "Automne", winter: "Hiver" };

/** Où en est un souhait : encore une envie, devenu un voyage, ou fait. */
export type WishStage = "wish" | "planned" | "done";
export const WISH_STAGE_LABELS: Record<WishStage, string> = { wish: "Souhait", planned: "Voyage prévu", done: "Réalisé" };

export type WishDetails = {
  priority: WishPriority | null;
  season: WishSeason | null;
  year: number | null;
  days: number | null;
  budgetCents: number | null;
  savedCents: number | null;
};

export type WishRow = WishDetails & {
  placeId: string;
  name: string;
  countryCode: string | null;
  activities: string | null;
  stage: WishStage;
  /** Jour où le lieu est devenu un souhait ; null si la source ne le dit pas (épingle importée, jamais détaillée). */
  wishedOn: string | null;
  plannedOn: string | null;
  trip: { id: string; title: string; startsOn: string | null } | null;
  /** Première visite datée, pour un souhait réalisé. */
  visitedOn: string | null;
};

export const WISH_SORTS = ["priorite", "quand", "budget", "jour", "nom"] as const;
export type WishSort = (typeof WISH_SORTS)[number];
export const WISH_SORT_LABELS: Record<WishSort, string> = {
  priorite: "Priorité",
  quand: "Quand",
  budget: "Budget",
  jour: "Coût par jour",
  nom: "Nom",
};

export function readWishSort(value: string | string[] | undefined): WishSort {
  const raw = Array.isArray(value) ? value[0] : value;
  return (WISH_SORTS as readonly string[]).includes(raw ?? "") ? (raw as WishSort) : "priorite";
}

/** Budget divisé par la durée ; null si l'un des deux manque. */
export function costPerDayCents(wish: Pick<WishDetails, "budgetCents" | "days">): number | null {
  if (wish.budgetCents === null || wish.days === null || wish.days <= 0) return null;
  return Math.round(wish.budgetCents / wish.days);
}

/** Part du budget déjà mise de côté, de 0 à 100 ; null sans budget ou sans épargne notée. */
export function savedPercent(wish: Pick<WishDetails, "budgetCents" | "savedCents">): number | null {
  if (wish.budgetCents === null || wish.budgetCents <= 0 || wish.savedCents === null) return null;
  return Math.min(100, Math.round((wish.savedCents / wish.budgetCents) * 100));
}

/** Ce qu'il reste à mettre de côté ; jamais négatif. */
export function leftToSaveCents(wish: Pick<WishDetails, "budgetCents" | "savedCents">): number | null {
  if (wish.budgetCents === null) return null;
  return Math.max(0, wish.budgetCents - (wish.savedCents ?? 0));
}

const SEASON_RANK: Record<WishSeason, number> = { winter: 0, spring: 1, summer: 2, autumn: 3 };

/** « Été 2027 », « 2027 », « Été » ou null. */
export function whenLabel(wish: Pick<WishDetails, "season" | "year">): string | null {
  const season = wish.season ? WISH_SEASON_LABELS[wish.season] : null;
  if (season && wish.year) return `${season} ${wish.year}`;
  return season ?? (wish.year ? String(wish.year) : null);
}

/** Un nombre absent se range toujours en dernier, quel que soit le sens du tri. */
const byNumber = (a: number | null, b: number | null) => (a === null ? (b === null ? 0 : 1) : b === null ? -1 : a - b);

/** Tri stable : la clé choisie, puis la priorité, puis le nom. */
export function sortWishes<T extends WishRow>(wishes: readonly T[], sort: WishSort): T[] {
  const name = (a: T, b: T) => a.name.localeCompare(b.name, "fr") || a.placeId.localeCompare(b.placeId);
  const when = (w: T) => (w.year === null ? null : w.year * 4 + (w.season ? SEASON_RANK[w.season] : 0));
  const key: Record<WishSort, (a: T, b: T) => number> = {
    priorite: (a, b) => byNumber(a.priority, b.priority),
    quand: (a, b) => byNumber(when(a), when(b)),
    budget: (a, b) => byNumber(a.budgetCents, b.budgetCents),
    jour: (a, b) => byNumber(costPerDayCents(a), costPerDayCents(b)),
    nom: () => 0,
  };
  return [...wishes].sort((a, b) => key[sort](a, b) || byNumber(a.priority, b.priority) || name(a, b));
}

export type WishTotals = { count: number; withBudget: number; budgetCents: number; savedCents: number; days: number };

/** Totaux des souhaits encore ouverts : seuls les montants notés s'additionnent. */
export function wishTotals(wishes: readonly WishRow[]): WishTotals {
  const open = wishes.filter((w) => w.stage !== "done");
  return {
    count: open.length,
    withBudget: open.filter((w) => w.budgetCents !== null).length,
    budgetCents: open.reduce((n, w) => n + (w.budgetCents ?? 0), 0),
    savedCents: open.reduce((n, w) => n + (w.savedCents ?? 0), 0),
    days: open.reduce((n, w) => n + (w.days ?? 0), 0),
  };
}

/** Le fil d'un souhait, dans l'ordre : souhaité, voyage prévu, réalisé. Une étape sans jour connu le dit. */
export function wishHistory(wish: WishRow): { stage: WishStage; on: string | null }[] {
  const steps: { stage: WishStage; on: string | null }[] = [{ stage: "wish", on: wish.wishedOn }];
  if (wish.trip || wish.plannedOn) steps.push({ stage: "planned", on: wish.plannedOn });
  if (wish.stage === "done") steps.push({ stage: "done", on: wish.visitedOn });
  return steps;
}
