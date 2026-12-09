import { weekdayOf } from "../../lib/time";

/**
 * Règles pures du module Santé, partagées par le cœur et l'interface.
 */
export const TREATMENT_KINDS = { supplement: "Complément", medication: "Médicament" } as const;
export type TreatmentKind = keyof typeof TREATMENT_KINDS;

export const UNITS = {
  comprime: ["comprimé", "comprimés"],
  gelule: ["gélule", "gélules"],
  goutte: ["goutte", "gouttes"],
  ml: ["ml", "ml"],
  sachet: ["sachet", "sachets"],
  dose: ["dose", "doses"],
  application: ["application", "applications"],
} as const;
export type Unit = keyof typeof UNITS;
export const UNIT_IDS = Object.keys(UNITS) as [Unit, ...Unit[]];

const NUMBER = new Intl.NumberFormat("fr-BE", { maximumFractionDigits: 2 });

/** « 1 comprimé », « 2 gélules », « 0,5 ml ». */
export function formatDose(dose: number, unit: Unit): string {
  const [one, many] = UNITS[unit];
  return `${NUMBER.format(dose)} ${dose > 1 ? many : one}`;
}

/**
 * Titres des éléments de santé (items.title) : génériques, pour que la
 * recherche, les liens et le journal ne disent rien (ADR 0024). Seul un
 * complément NON discret garde son nom.
 */
export const GENERIC_TITLES = {
  treatment: "Traitement",
  condition: "Problème de santé",
  vaccine: "Vaccin",
  appointment: "Rendez-vous médical",
  labReport: "Prise de sang",
} as const;

export function treatmentItemTitle(name: string, discreet: boolean): string {
  return discreet ? GENERIC_TITLES.treatment : name.slice(0, 200);
}

export const WEEKDAY_LABELS = ["lun.", "mar.", "mer.", "jeu.", "ven.", "sam.", "dim."] as const;

/** Heures de prise d'un traitement ce jour-là (vide : pas de prise prévue, ou « au besoin »). */
export function slotTimesOn(
  treatment: { active: boolean; times: string[]; weekdays: number[]; startsOn: string; endsOn: string | null },
  date: string,
): string[] {
  if (!treatment.active || date < treatment.startsOn || (treatment.endsOn && date > treatment.endsOn)) return [];
  if (treatment.weekdays.length && !treatment.weekdays.includes(weekdayOf(date))) return [];
  return [...treatment.times].sort();
}

/** « tous les jours », « lun., mer., ven. », « au besoin ». */
export function formatSchedule(times: string[], weekdays: number[]): string {
  if (!times.length) return "au besoin";
  const days =
    weekdays.length && weekdays.length < 7
      ? [...weekdays]
          .sort()
          .map((d) => WEEKDAY_LABELS[d])
          .join(", ")
      : "tous les jours";
  return `${days} à ${[...times].sort().join(", ")}`;
}

/** Jours de stock restants au rythme prévu (null si inconnu ou « au besoin »). */
export function daysOfStock(stock: number | null, dose: number, times: string[], weekdays: number[]): number | null {
  if (stock === null || !times.length) return null;
  const perWeek = dose * times.length * (weekdays.length || 7);
  return perWeek > 0 ? Math.floor((stock / perWeek) * 7) : null;
}

/** « 8 h », « 8 h 30 » (heure d'un créneau, sans rien dire de ce qu'on prend). */
export function formatSlot(time: string): string {
  const [h, m] = time.split(":");
  return `${Number(h)} h${m === "00" ? "" : ` ${m}`}`;
}
