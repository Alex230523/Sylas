import { addDays } from "./time";

/**
 * Les jours qui comptent sans être des rendez-vous (demande d'Alex du
 * 17/12/2026) : jours fériés légaux en Belgique, fêtes religieuses, fêtes
 * courantes. Calculés, jamais écrits dans Apple Calendar : rien à
 * synchroniser, rien à supprimer, et l'agenda d'Alex reste le sien.
 * Les anniversaires viennent du carnet de contacts (src/domains/crm).
 */
export type SpecialDayKind = "ferie" | "religieuse" | "courante" | "anniversaire";
export type SpecialDay = { date: string; label: string; kind: SpecialDayKind };

export const SPECIAL_DAY_LABELS: Record<SpecialDayKind, string> = {
  ferie: "Jour férié",
  religieuse: "Fête religieuse",
  courante: "Fête",
  anniversaire: "Anniversaire",
};

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

/** Dimanche de Pâques (calendrier grégorien, algorithme anonyme dit « de Meeus »). */
export function easterSunday(year: number): string {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return `${year}-${pad(month)}-${pad(day)}`;
}

/** Le n-ième dimanche d'un mois (fête des mères et des pères en Belgique). */
function nthSunday(year: number, month: number, n: number): string {
  const first = new Date(Date.UTC(year, month - 1, 1)).getUTCDay();
  const day = 1 + ((7 - first) % 7) + 7 * (n - 1);
  return `${year}-${pad(month)}-${pad(day)}`;
}

export function specialDaysOfYear(year: number): SpecialDay[] {
  const easter = easterSunday(year);
  const on = (month: number, day: number) => `${year}-${pad(month)}-${pad(day)}`;
  const days: SpecialDay[] = [
    // Les dix jours fériés légaux en Belgique.
    { date: on(1, 1), label: "Nouvel An", kind: "ferie" },
    { date: addDays(easter, 1), label: "Lundi de Pâques", kind: "ferie" },
    { date: on(5, 1), label: "Fête du Travail", kind: "ferie" },
    { date: addDays(easter, 39), label: "Ascension", kind: "ferie" },
    { date: addDays(easter, 50), label: "Lundi de Pentecôte", kind: "ferie" },
    { date: on(7, 21), label: "Fête nationale", kind: "ferie" },
    { date: on(8, 15), label: "Assomption", kind: "ferie" },
    { date: on(11, 1), label: "Toussaint", kind: "ferie" },
    { date: on(11, 11), label: "Armistice", kind: "ferie" },
    { date: on(12, 25), label: "Noël", kind: "ferie" },
    // Fêtes religieuses qui ne sont pas fériées.
    { date: on(1, 6), label: "Épiphanie", kind: "religieuse" },
    { date: addDays(easter, -46), label: "Mercredi des Cendres", kind: "religieuse" },
    { date: addDays(easter, -7), label: "Rameaux", kind: "religieuse" },
    { date: addDays(easter, -2), label: "Vendredi saint", kind: "religieuse" },
    { date: easter, label: "Pâques", kind: "religieuse" },
    { date: addDays(easter, 49), label: "Pentecôte", kind: "religieuse" },
    { date: on(12, 24), label: "Veille de Noël", kind: "religieuse" },
    // Fêtes courantes.
    { date: on(2, 2), label: "Chandeleur", kind: "courante" },
    { date: on(2, 14), label: "Saint-Valentin", kind: "courante" },
    { date: addDays(easter, -47), label: "Mardi gras", kind: "courante" },
    { date: nthSunday(year, 5, 2), label: "Fête des mères", kind: "courante" },
    { date: nthSunday(year, 6, 2), label: "Fête des pères", kind: "courante" },
    { date: on(10, 31), label: "Halloween", kind: "courante" },
    { date: on(12, 6), label: "Saint-Nicolas", kind: "courante" },
    { date: on(12, 31), label: "Réveillon du Nouvel An", kind: "courante" },
  ];
  return days.sort((x, y) => x.date.localeCompare(y.date));
}

/** Les jours spéciaux entre deux dates (incluses), toutes années confondues. */
export function specialDaysBetween(from: string, to: string): SpecialDay[] {
  const years: number[] = [];
  for (let y = Number(from.slice(0, 4)); y <= Number(to.slice(0, 4)); y++) years.push(y);
  return years.flatMap(specialDaysOfYear).filter((d) => d.date >= from && d.date <= to);
}

const comparable = (text: string) =>
  text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\(\d+ ans\)/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

/**
 * Pas de fête en double dans la semaine (plan unique 03) : un même jour
 * calculé deux fois n'apparaît qu'une fois, et un jour calculé s'efface devant
 * l'événement « journée entière » d'Apple Calendar qui le porte déjà (un
 * calendrier de jours fériés abonné, l'anniversaire du calendrier
 * « Anniversaires » d'Apple). L'événement, lui, reste à sa place.
 */
export function withoutDuplicateDays(
  specials: readonly SpecialDay[],
  allDayEvents: readonly { date: string; title: string }[],
): SpecialDay[] {
  const seen = new Set<string>();
  return specials.filter((d) => {
    const label = comparable(d.label);
    const key = `${d.date}|${label}`;
    if (seen.has(key)) return false;
    seen.add(key);
    if (label.length < 4) return true;
    return !allDayEvents.some((e) => {
      if (e.date !== d.date) return false;
      const title = comparable(e.title);
      return title === label || title.includes(label) || (title.length >= 4 && label.includes(title));
    });
  });
}
