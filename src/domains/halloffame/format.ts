/**
 * Hall of Fame (lot 6) : catégories des billets et des trophées, mesures des
 * objectifs de l'année, saisons, texte du cadre de l'année. Fichier pur.
 */

export const TICKET_CATEGORIES = [
  "cinema",
  "concert",
  "theatre",
  "show",
  "sport",
  "festival",
  "museum",
  "restaurant",
  "flight",
  "train",
  "bus",
  "boat",
  "hotel",
  "rental",
  "other",
] as const;
export type TicketCategory = (typeof TICKET_CATEGORIES)[number];

export const TICKET_LABELS: Record<TicketCategory, { one: string; many: string }> = {
  cinema: { one: "Cinéma", many: "séances de cinéma" },
  concert: { one: "Concert", many: "concerts" },
  theatre: { one: "Théâtre", many: "pièces de théâtre" },
  show: { one: "Spectacle", many: "spectacles" },
  sport: { one: "Match, course", many: "matchs et courses" },
  festival: { one: "Festival", many: "festivals" },
  museum: { one: "Musée, expo", many: "musées et expos" },
  restaurant: { one: "Restaurant", many: "restaurants" },
  flight: { one: "Vol", many: "vols" },
  train: { one: "Train", many: "trains" },
  bus: { one: "Bus, car", many: "bus et cars" },
  boat: { one: "Bateau", many: "bateaux" },
  hotel: { one: "Hôtel, logement", many: "nuits réservées" },
  rental: { one: "Location", many: "locations" },
  other: { one: "Autre", many: "autres billets" },
};

export function ticketLabel(category: string): string {
  return (TICKET_LABELS as Record<string, { one: string }>)[category]?.one ?? category;
}

/** Billets de voyage : un vol, un train ou un hôtel loin de chez soi fait naître (ou rejoint) un voyage. */
export const TRAVEL_TICKETS: readonly TicketCategory[] = ["flight", "train", "bus", "boat", "hotel", "rental"];

/** Billets « souvenir » : la frise et le récap les comptent comme des sorties. */
export const OUTING_TICKETS: readonly TicketCategory[] = [
  "cinema",
  "concert",
  "theatre",
  "show",
  "sport",
  "festival",
  "museum",
  "restaurant",
];

export const TROPHY_CATEGORIES = ["sport", "voyage", "culture", "bucket", "objectif", "vie"] as const;
export type TrophyCategory = (typeof TROPHY_CATEGORIES)[number];

export const TROPHY_LABELS: Record<TrophyCategory, string> = {
  sport: "Sport",
  voyage: "Voyage",
  culture: "Culture",
  bucket: "Bucket list",
  objectif: "Objectif",
  vie: "Vie",
};

export const LIFE_GOAL_METRICS = [
  "countries",
  "new_countries",
  "trips",
  "tickets",
  "sport_sessions",
  "sport_km",
  "trophies",
  "bucket",
  "books",
  "films",
  "manual",
] as const;
export type LifeGoalMetric = (typeof LIFE_GOAL_METRICS)[number];

export const LIFE_GOAL_LABELS: Record<LifeGoalMetric, { label: string; unit: string }> = {
  countries: { label: "Pays visités dans l'année", unit: "pays" },
  new_countries: { label: "Nouveaux pays", unit: "pays" },
  trips: { label: "Voyages", unit: "voyages" },
  tickets: { label: "Billets (concerts, cinéma…)", unit: "billets" },
  sport_sessions: { label: "Séances de sport", unit: "séances" },
  sport_km: { label: "Kilomètres de sport", unit: "km" },
  trophies: { label: "Trophées gagnés", unit: "trophées" },
  bucket: { label: "Lignes de la bucket list cochées", unit: "lignes" },
  books: { label: "Livres lus (Inventaire)", unit: "livres" },
  films: { label: "Films vus (Streameo)", unit: "films" },
  manual: { label: "Compté à la main", unit: "" },
};

/** Progression d'un objectif : pourcentage (0 à 100) et atteint ou non. */
export function goalProgress(value: number, target: number): { percent: number; reached: boolean } {
  if (target <= 0) return { percent: 100, reached: true };
  return { percent: Math.min(100, Math.floor((value / target) * 100)), reached: value >= target };
}

/**
 * Où en est-on par rapport au temps écoulé de l'année ? « en avance » si la
 * progression dépasse la part de l'année passée de plus de 5 points.
 */
export function goalPace(percent: number, year: number, today: string): "ahead" | "on_track" | "behind" | "done" | "over" {
  if (percent >= 100) return "done";
  const currentYear = Number(today.slice(0, 4));
  if (currentYear > year) return "over";
  if (currentYear < year) return "on_track";
  const start = Date.UTC(year, 0, 1);
  const end = Date.UTC(year + 1, 0, 1);
  const elapsed = ((Date.parse(`${today}T12:00:00Z`) - start) / (end - start)) * 100;
  if (percent >= elapsed + 5) return "ahead";
  if (percent + 5 < elapsed) return "behind";
  return "on_track";
}

export const PACE_LABELS = {
  ahead: "En avance",
  on_track: "Dans les temps",
  behind: "En retard",
  done: "Atteint",
  over: "Année finie",
} as const;

export type Season = "hiver" | "printemps" | "été" | "automne";

export function seasonOf(month: number): Season {
  if (month === 12 || month <= 2) return "hiver";
  if (month <= 5) return "printemps";
  if (month <= 8) return "été";
  return "automne";
}

/** « 2026-12 » → « décembre 2026 ». */
export function monthLabel(month: string): string {
  return new Intl.DateTimeFormat("fr-BE", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${month}-15T12:00:00Z`));
}

export type RecapStats = {
  year: number;
  /** Pays où Alex a été dans l'année (codes ISO). */
  countries: string[];
  /** Pays découverts dans l'année (première visite). */
  newCountries: string[];
  trips: number;
  travelNights: number;
  tickets: Partial<Record<TicketCategory, number>>;
  sportSessions: number;
  sportKm: number;
  trophies: number;
  bucketDone: number;
  /** Livres lus dans l'année : module Inventaire (lot 8, livres « lu » avec une date de fin). */
  booksRead: number;
  /** Films différents finis dans l'année sur Streameo (lot 9). */
  filmsWatched: number;
};

const plural = (n: number, one: string, many: string) => `${n} ${n > 1 ? many : one}`;

/**
 * Texte du cadre hexagonal de l'année, écrit par SYLAS à partir des chiffres
 * (sans IA) : une ligne par fait marquant, 400 caractères au plus.
 */
export function defaultFrameText(stats: RecapStats): string {
  const lines = [String(stats.year)];
  if (stats.countries.length) lines.push(plural(stats.countries.length, "pays", "pays"));
  if (stats.newCountries.length) lines.push(plural(stats.newCountries.length, "nouveau pays", "nouveaux pays"));
  if (stats.trips) lines.push(plural(stats.trips, "voyage", "voyages"));
  const concerts = stats.tickets.concert ?? 0;
  if (concerts) lines.push(plural(concerts, "concert", "concerts"));
  const cinema = stats.tickets.cinema ?? 0;
  if (cinema) lines.push(`${cinema} ${cinema > 1 ? "films au cinéma" : "film au cinéma"}`);
  if (stats.sportSessions) lines.push(plural(stats.sportSessions, "séance", "séances"));
  if (stats.sportKm >= 1) lines.push(`${Math.round(stats.sportKm).toLocaleString("fr-BE")} km`);
  if (stats.booksRead) lines.push(plural(stats.booksRead, "livre", "livres"));
  if (stats.filmsWatched) lines.push(plural(stats.filmsWatched, "film sur Streameo", "films sur Streameo"));
  if (stats.trophies) lines.push(plural(stats.trophies, "trophée", "trophées"));
  if (stats.bucketDone) lines.push(plural(stats.bucketDone, "rêve coché", "rêves cochés"));
  return lines.join("\n").slice(0, 400);
}
