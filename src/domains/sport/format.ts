/**
 * Fonctions pures du sport : sports normalisés, durées, distances, allures,
 * titres des séances. Sans dépendance à Node : les écrans s'en servent aussi.
 *
 * Un sport normalisé regroupe les noms qu'Apple Santé (en anglais ou en
 * français selon la langue de l'iPhone) ou une saisie donnent à une séance :
 * « Outdoor Run » et « Course à pied » sont tous deux `running`.
 */
export const SPORTS = {
  running: { label: "Course à pied", distance: true },
  cycling: { label: "Vélo", distance: true },
  walking: { label: "Marche", distance: true },
  hiking: { label: "Randonnée", distance: true },
  swimming: { label: "Natation", distance: true },
  strength: { label: "Musculation", distance: false },
  calisthenics: { label: "Calisthenics", distance: false },
  hiit: { label: "HIIT et cross-training", distance: false },
  yoga: { label: "Yoga et mobilité", distance: false },
  climbing: { label: "Escalade", distance: false },
  rowing: { label: "Rameur et aviron", distance: true },
  cardio: { label: "Cardio en salle", distance: false },
  team: { label: "Sport collectif", distance: false },
  racket: { label: "Sport de raquette", distance: false },
  martial: { label: "Sport de combat", distance: false },
  winter: { label: "Ski et glisse", distance: true },
  other: { label: "Autre", distance: false },
} as const satisfies Record<string, { label: string; distance: boolean }>;

export type Sport = keyof typeof SPORTS;
export const SPORT_IDS = Object.keys(SPORTS) as [Sport, ...Sport[]];

export function isSport(value: string): value is Sport {
  return Object.hasOwn(SPORTS, value);
}

export function sportLabel(sport: string): string {
  return isSport(sport) ? SPORTS[sport].label : sport;
}

/**
 * Motifs reconnus dans le nom d'une séance, dans l'ordre : le premier qui
 * correspond gagne (« Stair Climbing » est du cardio avant d'être de
 * l'escalade, « Hiking » une randonnée avant d'être une marche).
 */
const PATTERNS: [Sport, RegExp][] = [
  ["calisthenics", /calisth|street ?workout|poids du corps|bodyweight/],
  ["hiking", /hik|randonn|trek/],
  ["cardio", /ellipti|stair|escalier|stepper|mixed cardio|cardio/],
  ["running", /\brun|running|jog|course|courir|trail|footing/],
  ["cycling", /cycl|bike|biking|velo|spinning|bmx/],
  ["walking", /walk|marche|promenade/],
  ["swimming", /swim|natation|nage|piscine|open water|eau libre/],
  ["rowing", /rowing|rameur|aviron|paddl|kayak|canoe/],
  ["hiit", /hiit|high intensity|interval|fractionn|crossfit|cross ?training|bootcamp/],
  ["yoga", /yoga|pilates|flexib|stretch|etirement|mobilit|mind and body|cool ?down|recuperation|tai chi/],
  ["strength", /strength|muscu|weight|halter|renforcement|core|gainage|functional|fonctionnel/],
  ["climbing", /climb|escalade|bloc|boulder/],
  ["team", /soccer|football|basket|volley|hockey|rugby|handball|team|collectif|cricket/],
  ["racket", /tennis|padel|badminton|squash|pickleball|racquet|raquette|ping/],
  ["martial", /box|kick|martial|karate|judo|taekwondo|wrestl|lutte|combat|mma/],
  ["winter", /ski|snowboard|glisse|skating|patin/],
];

/** Nom d'Apple Santé ou saisi → sport normalisé (« autre » si rien ne correspond). */
export function normalizeSport(name: string): Sport {
  const clean = name
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "");
  for (const [sport, pattern] of PATTERNS) if (pattern.test(clean)) return sport;
  return "other";
}

/** Sports qui se pratiquent en salle (une arrivée à la Basic-Fit peut être confirmée par l'un d'eux). */
const GYM_SPORTS: ReadonlySet<Sport> = new Set(["strength", "calisthenics", "hiit", "cardio", "rowing", "yoga", "other"]);

export function isGymSport(sport: Sport, indoor: boolean | null): boolean {
  return GYM_SPORTS.has(sport) || indoor === true;
}

const DECIMAL_1 = new Intl.NumberFormat("fr-BE", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const INTEGER = new Intl.NumberFormat("fr-BE", { maximumFractionDigits: 0 });

/** Nombre entier à la belge (« 1 234 »). */
export function formatInteger(value: number): string {
  return INTEGER.format(Math.round(value));
}

/** 3900 → « 1 h 05 » ; 2700 → « 45 min » ; 50 → « 1 min ». */
export function formatDuration(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds)) return "—";
  const minutes = Math.max(0, Math.round(seconds / 60));
  if (minutes < 60) return `${Math.max(minutes, seconds > 0 ? 1 : 0)} min`;
  const hours = Math.floor(minutes / 60);
  return `${hours} h ${String(minutes % 60).padStart(2, "0")}`;
}

/** 8240 → « 8,2 km » ; 850 → « 850 m » ; 123 400 → « 123 km ». */
export function formatDistance(meters: number | null | undefined): string {
  if (meters === null || meters === undefined || !Number.isFinite(meters)) return "—";
  if (meters < 1000) return `${Math.round(meters)} m`;
  const km = meters / 1000;
  return km >= 100 ? `${formatInteger(km)} km` : `${DECIMAL_1.format(km)} km`;
}

/** Kilomètres (pour le matériel et les objectifs) : « 2 512 km », « 8,5 km ». */
export function formatKm(km: number): string {
  return km >= 100 ? `${formatInteger(km)} km` : `${DECIMAL_1.format(km)} km`;
}

/**
 * Allure (course, marche, randonnée : « 5:12 /km ») ou vitesse (vélo, ski :
 * « 28,4 km/h ») ; null sans distance ni durée utiles.
 */
export function formatPace(sport: Sport, seconds: number | null, meters: number | null): string | null {
  if (!seconds || !meters || seconds <= 0 || meters < 100) return null;
  if (sport === "running" || sport === "walking" || sport === "hiking") {
    const perKm = Math.round(seconds / (meters / 1000));
    return `${Math.floor(perKm / 60)}:${String(perKm % 60).padStart(2, "0")} /km`;
  }
  if (sport === "swimming") {
    const per100 = Math.round(seconds / (meters / 100));
    return `${Math.floor(per100 / 60)}:${String(per100 % 60).padStart(2, "0")} /100 m`;
  }
  if (sport === "cycling" || sport === "winter" || sport === "rowing") {
    return `${DECIMAL_1.format(meters / 1000 / (seconds / 3600))} km/h`;
  }
  return null;
}

/** Titre de l'élément d'une séance : « Séance B — Dos et biceps », « Course à pied · 8,2 km », « Basic-Fit ». */
export function workoutTitle(input: {
  sport: Sport;
  activityName: string;
  routineName?: string | null;
  distanceM?: number | null;
  status?: "done" | "pending" | "dismissed" | "planned";
}): string {
  const base = input.routineName
    ? `Séance ${input.routineName}`
    : SPORTS[input.sport].distance && input.distanceM && input.distanceM >= 100
      ? `${SPORTS[input.sport].label} · ${formatDistance(input.distanceM)}`
      : input.sport === "other"
        ? input.activityName.trim()
        : SPORTS[input.sport].label;
  const title = input.status === "pending" ? `${base} (à confirmer)` : input.status === "planned" ? `${base} (prévue)` : base;
  return title.slice(0, 500) || "Séance";
}

/** Ressenti d'une séance, 1 à 5. */
export const FEELINGS = ["Très dure", "Dure", "Correcte", "Bonne", "Facile"] as const;

export function feelingLabel(value: number | null): string | null {
  return value && value >= 1 && value <= 5 ? FEELINGS[value - 1]! : null;
}

/** Jours de la semaine, 1 = lundi … 7 = dimanche (comme `sport_settings.training_weekdays`). */
export const WEEKDAYS = ["lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi", "dimanche"] as const;

export function weekdaysLabel(days: readonly number[]): string {
  if (!days.length) return "aucun jour fixe";
  return [...days]
    .sort((a, b) => a - b)
    .map((d) => WEEKDAYS[d - 1]?.slice(0, 3) ?? "?")
    .join(", ");
}
