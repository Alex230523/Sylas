/**
 * Objectifs réunis (ADR 0074) : une même carte pour un objectif, d'où qu'il
 * vienne (sport, année, lecture…), et un même calcul du rythme. Pur.
 */
export const AREAS = { perso: "Perso", sport: "Sport", carriere: "Carrière", finance: "Finance" } as const;
export type Area = keyof typeof AREAS;

export type Pace = "done" | "ahead" | "on_track" | "behind" | "late" | "upcoming";
export const PACE_LABELS: Record<Pace, string> = {
  done: "Atteint",
  ahead: "En avance",
  on_track: "Dans les temps",
  behind: "En retard",
  late: "Échéance passée",
  upcoming: "Pas commencé",
};

export type ObjectiveCard = {
  id: string;
  area: Area;
  title: string;
  /** Page où l'objectif se pilote. */
  href: string;
  /** D'où vient l'objectif, en deux mots (« Sport », « Année 2027 »). */
  origin: string;
  /** « 12 / 20 livres », « dans 34 jours » : ce qui se lit d'un coup d'œil. */
  detail: string;
  /** Part atteinte, 0 à 100 ; `null` quand l'objectif ne se mesure pas (une course à venir). */
  percent: number | null;
  pace: Pace | null;
  /** Un mot plus juste que le rythme pour cette sorte d'objectif (« Dans le budget », « Dépassé »). */
  paceLabel?: string;
  startsOn: string | null;
  endsOn: string | null;
  status: "active" | "achieved" | "abandoned";
};

const day = (d: string) => Date.parse(`${d}T12:00:00Z`);

/** Part de la période écoulée aujourd'hui, 0 à 100. */
export function elapsedPercent(startsOn: string, endsOn: string, today: string): number {
  const span = day(endsOn) - day(startsOn);
  if (span <= 0) return today >= endsOn ? 100 : 0;
  return Math.max(0, Math.min(100, ((day(today) - day(startsOn)) / span) * 100));
}

/**
 * Où en est un objectif mesuré par rapport au temps écoulé de sa période :
 * « en avance » ou « en retard » quand l'écart dépasse 5 points, comme pour
 * les objectifs de l'année. Sans dates, pas de rythme.
 */
export function paceOf(percent: number, startsOn: string | null, endsOn: string | null, today: string): Pace | null {
  if (percent >= 100) return "done";
  if (!startsOn || !endsOn) return null;
  if (today > endsOn) return "late";
  if (today < startsOn) return "upcoming";
  const elapsed = elapsedPercent(startsOn, endsOn, today);
  if (percent >= elapsed + 5) return "ahead";
  if (percent + 5 < elapsed) return "behind";
  return "on_track";
}

/** Ce qu'il faudrait avoir atteint aujourd'hui pour finir pile à temps, dans l'unité de l'objectif. */
export function expectedValue(target: number, startsOn: string, endsOn: string, today: string): number {
  return Math.round(((target * elapsedPercent(startsOn, endsOn, today)) / 100) * 10) / 10;
}

export type Summary = { active: number; achieved: number; ahead: number; onTrack: number; behind: number; late: number };

/** Le résumé d'un ensemble d'objectifs : ceux en cours par rythme, et ceux atteints. */
export function summarize(cards: readonly ObjectiveCard[]): Summary {
  const s: Summary = { active: 0, achieved: 0, ahead: 0, onTrack: 0, behind: 0, late: 0 };
  for (const c of cards) {
    if (c.status === "achieved") s.achieved += 1;
    if (c.status !== "active") continue;
    s.active += 1;
    if (c.pace === "ahead") s.ahead += 1;
    else if (c.pace === "on_track") s.onTrack += 1;
    else if (c.pace === "behind") s.behind += 1;
    else if (c.pace === "late") s.late += 1;
  }
  return s;
}

const RANK: Record<Pace, number> = { late: 0, behind: 1, on_track: 2, ahead: 3, upcoming: 4, done: 5 };

/** Ordre de lecture : ce qui demande de l'attention d'abord, puis l'échéance la plus proche. */
export function byAttention(a: ObjectiveCard, b: ObjectiveCard): number {
  const rank = (c: ObjectiveCard) => (c.pace ? RANK[c.pace] : 2.5);
  return rank(a) - rank(b) || (a.endsOn ?? "9999").localeCompare(b.endsOn ?? "9999") || a.title.localeCompare(b.title);
}

const NUMBER = new Intl.NumberFormat("fr-BE", { maximumFractionDigits: 1 });
export const formatNumber = (n: number) => NUMBER.format(n);
