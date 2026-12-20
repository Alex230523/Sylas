import { addDays } from "../../lib/time";
import { HISTORY_RANGES, type HistoryRange } from "./format";

/**
 * Plan unique 29 : ce que la carte d'un projet calcule — écarts des chiffres sur 7 jours, 1 mois et
 * 1 an, résumé depuis la dernière visite, et ses deux actions. Sans base de données : la page, les
 * tests et un composant du navigateur peuvent l'importer.
 */

/**
 * Les blocs propres à certains projets (lot 14B) : les défraiements d'Alex et les financements du club
 * pour Tigerstorm, les versements de la société pour Prêt. La fenêtre les montre ; la carte en tire ses
 * actions.
 */
export const PROJECT_FEATURES: Record<string, { allowances?: boolean; funding?: boolean; payouts?: boolean; activity?: boolean }> = {
  tigerstorm: { allowances: true, funding: true },
  // Plan unique 33 : `activity` = le projet est une application vendue (clients, revenus de la société, support, dépôt).
  pret: { payouts: true, activity: true },
};

/** Ce qu'une action de carte ouvre dans la fenêtre du projet (`?action=`). */
export const WINDOW_ACTIONS = ["defraiement", "sponsor", "versement"] as const;
export type WindowAction = (typeof WINDOW_ACTIONS)[number];

export function parseWindowAction(value: string | undefined): WindowAction | null {
  return (WINDOW_ACTIONS as readonly string[]).includes(value ?? "") ? (value as WindowAction) : null;
}

type Point = { day: string; value: number };

/**
 * Tolérance autour du début d'une période : un jour sur 7 jours, trois sur un mois, 37 sur un an.
 * L'historique s'écrit à chaque lecture de l'application ; une lecture manquée ne doit pas tout masquer.
 */
export function rangeSlack(range: HistoryRange): number {
  return Math.max(1, Math.round(HISTORY_RANGES[range] / 10));
}

/**
 * L'écart d'un indicateur sur une période, seulement si la série est COMPARABLE : un point connu au
 * début de la période (à la tolérance près) et un point plus récent. Un historique commencé il y a trois
 * jours ne donne pas d'écart « sur 1 an » : la carte dit depuis quand elle sait, au lieu d'appeler
 * « 1 an » trois jours.
 */
export function comparableChange(
  points: readonly Point[],
  today: string,
  range: HistoryRange,
): { base: Point; last: Point; delta: number; percent: number | null } | null {
  const from = addDays(today, -HISTORY_RANGES[range]);
  const slack = rangeSlack(range);
  const sorted = points.filter((p) => p.day <= today).sort((a, b) => a.day.localeCompare(b.day));
  const near = sorted.filter((p) => p.day >= addDays(from, -slack) && p.day <= addDays(from, slack));
  if (!near.length) return null;
  // Le point le plus proche du début de la période ; à égalité, le plus ancien.
  const base = near.reduce((best, p) => (distance(p.day, from) < distance(best.day, from) ? p : best));
  const last = sorted[sorted.length - 1]!;
  if (last.day <= base.day) return null;
  const delta = round(last.value - base.value);
  return { base, last, delta, percent: base.value === 0 ? null : Math.round((delta / Math.abs(base.value)) * 100) };
}

function distance(a: string, b: string): number {
  return Math.abs(Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`));
}

function round(n: number): number {
  return Math.round(n * 100) / 100;
}

/**
 * Ce qu'un indicateur a bougé depuis la dernière visite : la valeur connue ce jour-là (ou avant) contre la
 * plus récente. Null s'il n'y a rien de connu à la date de la visite, ou rien de plus récent.
 */
export function changeSince(points: readonly Point[], seenDay: string): number | null {
  const sorted = [...points].sort((a, b) => a.day.localeCompare(b.day));
  const before = sorted.filter((p) => p.day <= seenDay);
  const base = before[before.length - 1];
  const last = sorted[sorted.length - 1];
  if (!base || !last || last.day <= base.day) return null;
  return round(last.value - base.value);
}

export type SinceVisit = {
  /** Instant ISO de la dernière ouverture de la fenêtre du projet. */
  seenAt: string;
  mails: number;
  newTasks: number;
  doneTasks: number;
  /** Les chiffres qui ont bougé, avec leur unité. */
  metrics: { label: string; delta: number; unit: string | null }[];
};

/** Les morceaux du résumé « depuis ta visite », dans l'ordre de lecture ; vide = rien de neuf. */
export function sinceVisitParts(s: SinceVisit): string[] {
  const parts: string[] = [];
  if (s.mails) parts.push(`${s.mails} mail${s.mails > 1 ? "s" : ""} arrivé${s.mails > 1 ? "s" : ""}`);
  if (s.newTasks) parts.push(`${s.newTasks} tâche${s.newTasks > 1 ? "s" : ""} ajoutée${s.newTasks > 1 ? "s" : ""}`);
  if (s.doneTasks) parts.push(`${s.doneTasks} tâche${s.doneTasks > 1 ? "s" : ""} faite${s.doneTasks > 1 ? "s" : ""}`);
  for (const m of s.metrics) parts.push(`${m.label} ${signed(m.delta)}${m.unit ? ` ${m.unit}` : ""}`);
  return parts;
}

/** « +3 », « −2 », « 0 », à la belge (virgule décimale, vrai signe moins). */
export function signed(n: number): string {
  const text = Math.abs(n).toLocaleString("fr-BE");
  return n > 0 ? `+${text}` : n < 0 ? `−${text}` : text;
}

export type ProjectAction = { label: string; href: string };

/**
 * Les deux actions d'une carte, adaptées au projet et aux modules allumés (les droits d'Alex dans
 * SYLAS) : d'abord ce que le projet a en propre (défraiement pour Tigerstorm, versement pour Prêt), puis
 * les demandes de son application branchée, ses mails, ses financements, ses documents.
 */
export function projectActions(
  contextId: string,
  apps: readonly { appId: string; open: number }[],
  modules: ReadonlySet<string>,
): ProjectAction[] {
  const features = PROJECT_FEATURES[contextId] ?? {};
  const inWindow = (action: WindowAction) => `/projets/${encodeURIComponent(contextId)}?action=${action}`;
  const out: ProjectAction[] = [];
  if (features.allowances) out.push({ label: "Noter un défraiement", href: inWindow("defraiement") });
  if (features.payouts) out.push({ label: "Noter un versement", href: inWindow("versement") });
  const app = apps[0];
  if (app && modules.has("mega-hub")) {
    const open = apps.reduce((n, a) => n + a.open, 0);
    out.push({ label: open ? `Demandes et tâches (${open})` : "Demandes et tâches", href: `/hub?app=${encodeURIComponent(app.appId)}` });
  }
  if (modules.has("mails")) out.push({ label: "Mails du projet", href: `/mails?vue=tout&casquette=${encodeURIComponent(contextId)}` });
  if (features.funding) out.push({ label: "Ajouter un sponsor", href: inWindow("sponsor") });
  if (modules.has("documents")) out.push({ label: "Documents", href: `/documents?contexte=${encodeURIComponent(contextId)}` });
  return out.slice(0, 2);
}
