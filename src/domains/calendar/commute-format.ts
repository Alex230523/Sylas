/**
 * Trajets et lieux (ADR 0085) : ce qui se calcule sans base. Les genres de lieux, les moyens de transport, et la
 * durée « d'habitude » d'un trajet, apprise de ceux qu'Alex a vraiment faits. Fichier pur.
 */
export const PLACE_KINDS = ["home", "work", "gym", "club", "station", "shop", "family", "other"] as const;
export type PlaceKind = (typeof PLACE_KINDS)[number];
export const PLACE_KIND_LABELS: Record<PlaceKind, string> = {
  home: "Domicile",
  work: "Travail",
  gym: "Salle de sport",
  club: "Club",
  station: "Gare ou arrêt",
  shop: "Magasin",
  family: "Famille et amis",
  other: "Autre",
};

export const COMMUTE_MODES = ["transit", "train", "bike", "walk", "car"] as const;
export type CommuteMode = (typeof COMMUTE_MODES)[number];
export const COMMUTE_MODE_LABELS: Record<CommuteMode, string> = {
  transit: "Transports en commun",
  train: "Train",
  bike: "Vélo",
  walk: "À pied",
  car: "Voiture",
};

/** Au-delà, ce n'est plus un trajet : Alex est resté quelque part entre les deux, ou un signal a manqué. */
export const MAX_COMMUTE_SECONDS = 4 * 3600;
/** En dessous, c'est un faux départ (la zone du lieu quittée puis retrouvée). */
export const MIN_COMMUTE_SECONDS = 60;
/** Le même signal reçu deux fois de suite (l'iPhone insiste parfois) ne compte qu'une fois. */
export const REPEAT_SECONDS = 180;
/** Il faut au moins ce nombre de trajets pour parler d'une habitude. */
export const HABIT_MIN_COMMUTES = 3;
/** L'habitude se lit sur les derniers trajets seulement : un déménagement ou un nouveau vélo la change. */
export const HABIT_WINDOW = 12;

export type MeasuredCommute = {
  fromPlaceId: string;
  toPlaceId: string;
  leftAt: Date;
  seconds: number;
  mode: CommuteMode | null;
};

export type CommuteHabit = {
  fromPlaceId: string;
  toPlaceId: string;
  mode: CommuteMode | null;
  count: number;
  /** Médiane des derniers trajets ; null tant qu'il y en a moins de trois. */
  usualSeconds: number | null;
  fastestSeconds: number;
  slowestSeconds: number;
  lastSeconds: number;
  lastAt: Date;
};

export function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle]! : Math.round((sorted[middle - 1]! + sorted[middle]!) / 2);
}

/**
 * Une ligne par trajet et par moyen de transport (le vélo et le tram ne se mélangent pas ; un trajet sans moyen
 * connu a sa propre ligne). L'aller et le retour sont deux trajets. Les plus récents d'abord.
 */
export function commuteHabits(commutes: readonly MeasuredCommute[]): CommuteHabit[] {
  const groups = new Map<string, MeasuredCommute[]>();
  for (const c of commutes) {
    const key = `${c.fromPlaceId}|${c.toPlaceId}|${c.mode ?? ""}`;
    groups.set(key, [...(groups.get(key) ?? []), c]);
  }
  return [...groups.values()]
    .map((group) => {
      const recent = [...group].sort((a, b) => b.leftAt.getTime() - a.leftAt.getTime()).slice(0, HABIT_WINDOW);
      const seconds = recent.map((c) => c.seconds);
      const last = recent[0]!;
      return {
        fromPlaceId: last.fromPlaceId,
        toPlaceId: last.toPlaceId,
        mode: last.mode,
        count: group.length,
        usualSeconds: recent.length >= HABIT_MIN_COMMUTES ? median(seconds) : null,
        fastestSeconds: Math.min(...seconds),
        slowestSeconds: Math.max(...seconds),
        lastSeconds: last.seconds,
        lastAt: last.leftAt,
      };
    })
    .sort((a, b) => b.lastAt.getTime() - a.lastAt.getTime());
}

/** « 24 min », « 1 h 05 ». Arrondi à la minute, jamais « 0 min ». */
export function formatCommute(seconds: number): string {
  const minutes = Math.max(1, Math.round(seconds / 60));
  if (minutes < 60) return `${minutes} min`;
  return `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, "0")}`;
}

/** Ce que dit une habitude : « d'habitude 24 min (de 21 min à 31 min) », ou « 26 min la dernière fois » avant trois trajets. */
export function habitSentence(habit: Pick<CommuteHabit, "usualSeconds" | "fastestSeconds" | "slowestSeconds" | "lastSeconds">): string {
  if (habit.usualSeconds === null) return `${formatCommute(habit.lastSeconds)} la dernière fois`;
  const range =
    formatCommute(habit.fastestSeconds) === formatCommute(habit.slowestSeconds)
      ? ""
      : ` (de ${formatCommute(habit.fastestSeconds)} à ${formatCommute(habit.slowestSeconds)})`;
  return `d'habitude ${formatCommute(habit.usualSeconds)}${range}`;
}
