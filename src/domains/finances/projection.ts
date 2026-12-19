import { addDays } from "../../lib/time";
import { addMonths, formatCents, monthEnd } from "./format";

/**
 * Prévision commune des finances (plan unique 25) : la même donnée pour Aujourd'hui (M1) et
 * la page Finances (M7), qui ne rangent pas leurs cartes dans le même ordre. Fonctions pures, en
 * centimes, sans Node : la lecture de la base est dans `forecast.ts`.
 *
 * Par périmètre (la casquette d'un budget : perso, club, société), jamais mélangés :
 * - le **solde daté** des comptes du budget à la dernière synchro (`asOf`) — réel ;
 * - le **passé** du mois (du 1er à `asOf`) : entrées et sorties réelles ;
 * - le **reste à venir** du mois (après `asOf` jusqu'à la fin du mois) et les **30 jours glissants** :
 *   mouvements prévus non encore passés par la banque ;
 * - la **fin de mois** = solde + tout ce qui bouge d'ici là (virements vers un compte hors budget
 *   compris : ils font baisser le disponible, sans être des dépenses).
 */

export type MovementSource = "actual" | "facture" | "abonnement";

/** Un mouvement prévu, signé (dépense négative). */
export type PlannedMovement = {
  on: string;
  amountCents: number;
  label: string;
  source: MovementSource;
  /** Virement interne au budget (entre deux de ses comptes, ou vers un compte hors budget). */
  transfer: boolean;
  /** Estimé par SYLAS (abonnement détecté) plutôt qu'annoncé (Actual, facture). */
  estimated: boolean;
};

export type PastMovement = { on: string; amountCents: number; transfer: boolean };

export type ProjectionInput = {
  today: string;
  /** Date du solde (jour de la dernière synchro réussie du budget le plus ancien du périmètre). */
  asOf: string;
  balanceCents: number;
  /** Mouvements du mois réellement passés (comptes du budget), chacun jusqu'à la synchro de son budget. */
  past: readonly PastMovement[];
  /** Mouvements après `asOf`, déjà dédoublonnés (voir `dedupePlanned`). */
  planned: readonly PlannedMovement[];
};

export type Flow = { incomeCents: number; spentCents: number; transfersCents: number };

export type Projection = {
  asOf: string;
  balanceCents: number;
  month: string;
  monthEnd: string;
  until30: string;
  past: Flow;
  rest: Flow & { movements: PlannedMovement[] };
  endOfMonthCents: number;
  next30: Flow & { movements: PlannedMovement[]; balanceCents: number };
  /** Plan unique 26 : les trois mois suivants, prévus seulement (ce qu'on sait d'ici là). */
  ahead: { month: string; incomeCents: number; spentCents: number; movements: number }[];
  /** Plan unique 26 : le solde jour par jour, du 1er du mois à la fin du mois suivant ; réel jusqu'à `asOf`. */
  daily: { on: string; balanceCents: number; planned: boolean }[];
};

/** Combien de mois au-delà du mois en cours la prévision regarde (les barres de la page Finances). */
export const AHEAD_MONTHS = 3;

function flowOf(list: readonly { amountCents: number; transfer: boolean }[]): Flow {
  let incomeCents = 0;
  let spentCents = 0;
  let transfersCents = 0;
  for (const m of list) {
    if (m.transfer) transfersCents += m.amountCents;
    else if (m.amountCents > 0) incomeCents += m.amountCents;
    else spentCents += -m.amountCents;
  }
  return { incomeCents, spentCents, transfersCents };
}

const net = (f: Flow) => f.incomeCents - f.spentCents + f.transfersCents;

export function project(input: ProjectionInput): Projection {
  const month = `${input.today.slice(0, 7)}-01`;
  const end = monthEnd(month);
  const until30 = addDays(input.today, 30);
  const after = [...input.planned]
    .filter((m) => m.on > input.asOf)
    .sort((a, b) => a.on.localeCompare(b.on) || a.label.localeCompare(b.label));
  const rest = after.filter((m) => m.on <= end);
  const next30 = after.filter((m) => m.on <= until30);
  const restFlow = flowOf(rest);
  const next30Flow = flowOf(next30);
  return {
    asOf: input.asOf,
    balanceCents: input.balanceCents,
    month,
    monthEnd: end,
    until30,
    // Chaque budget donne son passé jusqu'à sa propre synchro : la date commune (la plus ancienne) ne le coupe pas.
    past: flowOf(input.past.filter((m) => m.on >= month)),
    rest: { ...restFlow, movements: rest },
    endOfMonthCents: input.balanceCents + net(restFlow),
    next30: { ...next30Flow, movements: next30, balanceCents: input.balanceCents + net(next30Flow) },
    ahead: Array.from({ length: AHEAD_MONTHS }, (_, i) => {
      const m = addMonths(month, i + 1);
      const inMonth = after.filter((x) => x.on >= m && x.on <= monthEnd(m));
      const f = flowOf(inMonth);
      return { month: m, incomeCents: f.incomeCents, spentCents: f.spentCents, movements: inMonth.length };
    }),
    daily: dailyBalance(input, month, monthEnd(addMonths(month, 1)), after),
  };
}

/**
 * Le solde de chaque jour : avant la synchro, le solde moins ce qui est passé après ce jour ; après,
 * le solde plus ce qui est prévu d'ici là. Une seule formule pour les deux côtés, donc pas de marche
 * au jour de la synchro.
 */
function dailyBalance(input: ProjectionInput, from: string, to: string, planned: readonly PlannedMovement[]) {
  const out: Projection["daily"] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) {
    let cents = input.balanceCents;
    for (const m of input.past) if (m.on > d) cents -= m.amountCents;
    for (const m of planned) if (m.on <= d) cents += m.amountCents;
    out.push({ on: d, balanceCents: cents, planned: d > input.asOf });
  }
  return out;
}

/** Clé de rapprochement d'un bénéficiaire : minuscules, sans espaces en trop. */
export function payeeKey(label: string | null | undefined): string {
  return (label ?? "").trim().toLowerCase().replace(/\s+/g, " ");
}

/**
 * Pas de double compte : un abonnement détecté ne compte pas si Actual annonce déjà un mouvement
 * du même bénéficiaire à quinze jours près (une échéance planifiée dans Actual, même déplacée de
 * quelques jours : un loyer prévu le 2 et habituellement payé le 12 ne compte qu'une fois) ; une facture ne
 * compte pas si un mouvement d'Actual porte sa communication (`matchedBills`, lu en base).
 */
/** Écart toléré entre une échéance d'Actual et l'abonnement détecté du même bénéficiaire (plan unique 26). */
const NEAR_DAYS = 15;

export function dedupePlanned(
  actual: readonly PlannedMovement[],
  bills: readonly (PlannedMovement & { key: string })[],
  subscriptions: readonly (PlannedMovement & { key: string })[],
  actualKeys: readonly { key: string; on: string }[],
): PlannedMovement[] {
  const near = (a: string, b: string) => Math.abs(Date.parse(`${a}T12:00:00Z`) - Date.parse(`${b}T12:00:00Z`)) <= NEAR_DAYS * 86_400_000;
  const subs = subscriptions.filter((s) => !actualKeys.some((k) => k.key === s.key && near(k.on, s.on)));
  return [...actual, ...bills.map(({ key: _key, ...b }) => b), ...subs.map(({ key: _key, ...s }) => s)];
}

// ── Cartes ───────────────────────────────────────────────────────────────

/** Réel (déjà passé par la banque), prévu (annoncé ou estimé), ou les deux mêlés, toujours dit. */
export type CardNature = "reel" | "prevu" | "mixte";

export type ForecastCard = {
  key: "balance" | "income" | "spent" | "endOfMonth" | "next30";
  label: string;
  cents: number;
  /** Signe à écrire devant le montant (« + », « − » ou rien). */
  sign: "+" | "−" | "";
  nature: CardNature;
  note: string;
};

/** M1 (Aujourd'hui) : solde, entrées, sorties, prévision. M7 (Finances) : solde, prévision, entrées, sorties. */
export const CARD_ORDERS = {
  aujourdhui: ["balance", "income", "spent", "endOfMonth"],
  finances: ["balance", "endOfMonth", "income", "spent"],
} as const satisfies Record<string, readonly ForecastCard["key"][]>;

const MONTHS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];

/** « 19 déc. »-style sans Intl : « le 31 décembre ». */
function dayMonth(date: string): string {
  const [, m, d] = date.split("-").map(Number) as [number, number, number];
  return `${d === 1 ? "1er" : d} ${MONTHS[m - 1]}`;
}

/**
 * Les cartes d'un périmètre, dans l'ordre demandé. Les montants sont ceux de `project` ; les
 * libellés disent toujours si c'est passé ou prévu (« Solde au 19 décembre », « Prévu au
 * 31 décembre », « dont 650 € encore à venir »).
 */
export function forecastCards(p: Projection, order: keyof typeof CARD_ORDERS, scopeLabel: string, today?: string): ForecastCard[] {
  const monthName = MONTHS[Number(p.month.slice(5, 7)) - 1]!;
  // M1 (Aujourd'hui) parle du mois en cours sans le nommer, et d'« aujourd'hui » seulement si la synchro est du jour.
  const short = order === "aujourdhui";
  const income = p.past.incomeCents + p.rest.incomeCents;
  const spent = p.past.spentCents + p.rest.spentCents;
  const count = p.rest.movements.length;
  const cards: Record<ForecastCard["key"], ForecastCard> = {
    balance: {
      key: "balance",
      label: short && today === p.asOf ? "Solde aujourd'hui" : `Solde au ${dayMonth(p.asOf)}`,
      cents: p.balanceCents,
      sign: p.balanceCents < 0 ? "−" : "",
      nature: "reel",
      note: scopeLabel,
    },
    income: {
      key: "income",
      label: short ? "Entrées du mois" : `Entrées de ${monthName}`,
      cents: income,
      sign: "+",
      nature: p.rest.incomeCents ? "mixte" : "reel",
      note: p.rest.incomeCents ? `dont ${formatCents(p.rest.incomeCents)} encore à venir` : "toutes déjà passées",
    },
    spent: {
      key: "spent",
      label: short ? "Sorties du mois" : `Sorties de ${monthName}`,
      cents: spent,
      sign: "−",
      nature: p.rest.spentCents ? "mixte" : "reel",
      note: p.rest.spentCents ? `dont ${formatCents(p.rest.spentCents)} encore à venir` : "toutes déjà passées",
    },
    endOfMonth: {
      key: "endOfMonth",
      label: `Prévu au ${dayMonth(p.monthEnd)}`,
      cents: p.endOfMonthCents,
      sign: p.endOfMonthCents < 0 ? "−" : "",
      nature: "prevu",
      note: count ? `après ${count} mouvement${count > 1 ? "s" : ""} prévu${count > 1 ? "s" : ""}` : "aucun mouvement prévu d'ici là",
    },
    next30: {
      key: "next30",
      label: `Prévu au ${dayMonth(p.until30)}`,
      cents: p.next30.balanceCents,
      sign: p.next30.balanceCents < 0 ? "−" : "",
      nature: "prevu",
      note: `30 jours glissants · ${p.next30.movements.length} mouvement${p.next30.movements.length > 1 ? "s" : ""} prévu${p.next30.movements.length > 1 ? "s" : ""}`,
    },
  };
  return CARD_ORDERS[order].map((key) => {
    const card = cards[key];
    return { ...card, cents: Math.abs(card.cents) };
  });
}
