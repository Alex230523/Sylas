import { addDays, daysBetween } from "../../lib/time";

/**
 * Voyages (lot 6) : état d'un voyage, dates, sortes de lieux, checklist
 * type. Fichier pur, sans Node : sert aux écrans et au cœur.
 */

export type TripStatus = "idea" | "upcoming" | "ongoing" | "past";

export const TRIP_STATUS_LABELS: Record<TripStatus, string> = {
  idea: "Idée",
  upcoming: "À venir",
  ongoing: "En cours",
  past: "Passé",
};

/** Idée sans dates, à venir, en cours (aujourd'hui compris dans les dates) ou passé. */
export function tripStatus(trip: { startsOn: string | null; endsOn: string | null }, today: string): TripStatus {
  if (!trip.startsOn || !trip.endsOn) return "idea";
  if (today < trip.startsOn) return "upcoming";
  if (today > trip.endsOn) return "past";
  return "ongoing";
}

/** Nombre de nuits entre deux jours (« 3 au 9 » : 6 nuits). */
export function nightsBetween(startsOn: string, endsOn: string): number {
  return Math.max(0, daysBetween(startsOn, endsOn));
}

const DAY_MONTH = new Intl.DateTimeFormat("fr-BE", { day: "numeric", month: "long", timeZone: "UTC" });
const DAY_MONTH_YEAR = new Intl.DateTimeFormat("fr-BE", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
const DAY = new Intl.DateTimeFormat("fr-BE", { day: "numeric", timeZone: "UTC" });

const at = (day: string) => new Date(`${day}T12:00:00Z`);

/** « du 3 au 9 décembre 2026 », « du 28 décembre 2026 au 3 janvier 2027 », « le 3 décembre 2026 ». */
export function formatDateRange(startsOn: string, endsOn: string): string {
  if (startsOn === endsOn) return `le ${DAY_MONTH_YEAR.format(at(startsOn))}`;
  if (startsOn.slice(0, 7) === endsOn.slice(0, 7)) return `du ${DAY.format(at(startsOn))} au ${DAY_MONTH_YEAR.format(at(endsOn))}`;
  if (startsOn.slice(0, 4) === endsOn.slice(0, 4)) return `du ${DAY_MONTH.format(at(startsOn))} au ${DAY_MONTH_YEAR.format(at(endsOn))}`;
  return `du ${DAY_MONTH_YEAR.format(at(startsOn))} au ${DAY_MONTH_YEAR.format(at(endsOn))}`;
}

/** « dans 24 jours », « demain », « aujourd'hui ». */
export function countdown(today: string, day: string): string {
  const days = daysBetween(today, day);
  if (days <= 0) return "aujourd'hui";
  if (days === 1) return "demain";
  return `dans ${days} jours`;
}

/** `country` et `region` : une épingle posée sur un pays ou une région entière (atlas, Pin Traveler). */
export const PLACE_KINDS = ["city", "venue", "lodging", "transport", "nature", "other", "country", "region"] as const;
export type PlaceKind = (typeof PLACE_KINDS)[number];

export const PLACE_KIND_LABELS: Record<PlaceKind, string> = {
  city: "Ville",
  venue: "Salle, stade, musée",
  lodging: "Logement",
  transport: "Gare, aéroport",
  nature: "Nature",
  other: "Autre",
  country: "Pays",
  region: "Région",
};

/**
 * Checklist type d'un voyage : des tâches reliées au voyage, chacune pour
 * quelques jours avant le départ. Alex retire ce qui ne le concerne pas.
 */
export const CHECKLIST_TEMPLATE: readonly { title: string; daysBefore: number }[] = [
  { title: "Vérifier la validité des papiers d'identité", daysBefore: 30 },
  { title: "Réserver le logement", daysBefore: 21 },
  { title: "Assurance voyage et carte européenne d'assurance maladie", daysBefore: 14 },
  { title: "Télécharger les billets et les cartes hors ligne", daysBefore: 2 },
  { title: "Préparer la maison (plantes, courrier, poubelles)", daysBefore: 1 },
  { title: "Faire le sac", daysBefore: 1 },
];

/**
 * Liste de sac d'un trek (31/12/2026) : ajoutée à la checklist type quand le voyage est un trek. Des tâches
 * comme les autres : Alex retire ce qui ne le concerne pas, coche ce qui est dans le sac.
 */
export const TREK_PACK_TEMPLATE: readonly { title: string; daysBefore: number }[] = [
  { title: "Sac : couchage (tente, ou refuges réservés)", daysBefore: 7 },
  { title: "Sac : chaussures de marche et chaussettes de rechange", daysBefore: 3 },
  { title: "Sac : veste de pluie et couche chaude", daysBefore: 3 },
  { title: "Sac : eau (gourdes ou poche) et de quoi la filtrer", daysBefore: 2 },
  { title: "Sac : nourriture pour chaque jour de marche", daysBefore: 2 },
  { title: "Sac : frontale et batterie externe chargées", daysBefore: 2 },
  { title: "Sac : trousse de premiers secours et couverture de survie", daysBefore: 2 },
  { title: "Sac : tracé du trek et carte hors ligne sur le téléphone", daysBefore: 2 },
];

/** Une ligne de la checklist qui est un objet du sac (préfixe posé par la liste de sac d'un trek). */
export const isPackLine = (title: string) => title.startsWith("Sac : ");

/** Échéance d'une tâche de la checklist : jamais avant aujourd'hui. */
export function checklistDueOn(startsOn: string, daysBefore: number, today: string): string {
  const due = addDays(startsOn, -daysBefore);
  return due < today ? today : due;
}
