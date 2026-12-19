import type { Queryable } from "../../lib/db";
import { addDays, daysBetween } from "../../lib/time";
import { linkedAccounts, type LinkedAccount } from "./consents";
import { financeForecast, type ForecastSource } from "./forecast";
import { monthFlow } from "./month-flow";
import { listBudgets } from "./overview";
import { forecastCards, type ForecastCard, type PlannedMovement } from "./projection";

/**
 * Le bloc Finances de la page Aujourd'hui (plan unique 27, maquette M1). Il ne calcule rien de neuf :
 * les cartes viennent de la prévision commune (étape 25) et les catégories du même `monthFlow` que la
 * page Finances (étape 26), pour le même périmètre — les deux pages disent donc les mêmes montants à la
 * même date. Un seul périmètre montré à la fois : celui de la casquette filtrée, sinon le premier.
 *
 * Chaque cas a son état, pour qu'un bloc absent ne soit jamais un mystère : module coupé (`off`, le
 * seul où rien ne s'affiche), aucun budget ou jamais lu (`empty`, l'encart « Brancher »), lecture
 * impossible (`error`, avec reprise), et `ready` ; une casquette sans budget a son propre message.
 */
export type TodayPerimeter = {
  id: string;
  label: string;
  /** Solde, entrées, sorties, prévu à la fin du mois (ordre M1). */
  cards: ForecastCard[];
  /** Les cinq plus grosses catégories de dépenses passées du mois, puis « Autres ». */
  categories: { name: string; spentCents: number }[];
  otherCents: number;
  /** Entrées moins sorties déjà passées : le « Reste du mois » d'avant, gardé en détail. */
  restCents: number;
  /** Les prochains mouvements prévus (30 jours glissants), et combien d'autres la page Finances montre. */
  upcoming: PlannedMovement[];
  moreUpcoming: number;
  toClassify: number;
  sources: ForecastSource[];
  partial: boolean;
  renewal: ConsentRenewal | null;
};

/**
 * Tous les périmètres sont rendus d'un coup : le filtre par casquette de la page Aujourd'hui se fait
 * dans le navigateur, sans relire le serveur. Le premier (Perso) est celui qu'on voit sans filtre ;
 * une casquette filtrée montre le sien, ou dit qu'elle n'a pas de budget — jamais les chiffres d'un
 * autre périmètre à sa place.
 */
export type TodayFinance =
  | { state: "off" }
  | { state: "empty"; reason: "no_budget" | "never_synced" }
  | { state: "error" }
  | { state: "ready"; perimeters: TodayPerimeter[] };

/** Le consentement bancaire le plus proche de sa fin, à dire dans le bloc (la tâche de rappel vient à 14 jours). */
export type ConsentRenewal = { account: string; expiresOn: string; inDays: number; everyDays: number; reauth: boolean };

/** À combien de jours de sa fin un accès bancaire est signalé sur Aujourd'hui. */
export const RENEWAL_NOTICE_DAYS = 30;
/** Combien de mouvements à venir le bloc montre avant de renvoyer vers Finances. */
export const UPCOMING_SHOWN = 5;

/** L'accès à renouveler en premier : demandé par la banque, ou qui finit dans les 30 jours (déjà fini compris). */
export function nextRenewal(accounts: readonly LinkedAccount[], connectorIds: readonly string[], today: string): ConsentRenewal | null {
  const limit = addDays(today, RENEWAL_NOTICE_DAYS);
  const candidates = accounts
    .filter((a) => connectorIds.includes(a.connectorId))
    .filter((a) => a.bankSyncStatus === "reauth-required" || (a.expiresOn !== null && a.expiresOn <= limit))
    .map((a) => ({
      account: a.name,
      expiresOn: a.expiresOn ?? today,
      inDays: a.expiresOn ? daysBetween(today, a.expiresOn) : 0,
      everyDays: a.consentDays,
      reauth: a.bankSyncStatus === "reauth-required",
    }));
  // Ce que la banque refuse déjà passe d'abord ; puis la fin la plus proche.
  candidates.sort((a, b) => Number(b.reauth) - Number(a.reauth) || a.expiresOn.localeCompare(b.expiresOn));
  return candidates[0] ?? null;
}

export async function todayFinance(db: Queryable, today: string): Promise<TodayFinance> {
  const forecast = await financeForecast(db, today);
  if (forecast.state !== "ready") return forecast;
  const [budgets, accounts] = await Promise.all([listBudgets(db), linkedAccounts(db)]);
  const perimeters = await Promise.all(
    forecast.perimeters.map(async (perimeter): Promise<TodayPerimeter> => {
      const p = perimeter.projection;
      const ids = perimeter.connectorIds;
      const flow = await monthFlow(db, p.month, { connectorIds: ids, until: p.asOf });
      const upcoming = p.next30.movements.filter((m) => !m.transfer || m.amountCents !== 0);
      return {
        id: perimeter.id,
        label: perimeter.label,
        cards: forecastCards(p, "aujourdhui", perimeter.label, today),
        categories: flow.categories,
        otherCents: flow.otherCents,
        restCents: p.past.incomeCents - p.past.spentCents,
        upcoming: upcoming.slice(0, UPCOMING_SHOWN),
        moreUpcoming: Math.max(0, upcoming.length - UPCOMING_SHOWN),
        toClassify: budgets.filter((b) => ids.includes(b.connectorId)).reduce((n, b) => n + b.toClassify, 0),
        sources: perimeter.sources,
        partial: perimeter.partial,
        renewal: nextRenewal(accounts, ids, today),
      };
    }),
  );
  return { state: "ready", perimeters };
}
