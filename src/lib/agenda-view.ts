import { addDays, isLocalDate, startOfWeek } from "./time";

/**
 * Les trois vues de l'agenda (jour, 7 jours, mois) et le filtre par calendrier : tout tient dans
 * l'adresse de la page, pour qu'un lien, un retour arrière ou un favori rouvre exactement la même vue.
 */
export const AGENDA_VIEWS = [
  { id: "jour", label: "Jour" },
  { id: "semaine", label: "7 jours" },
  { id: "mois", label: "Mois" },
] as const;

export type AgendaView = (typeof AGENDA_VIEWS)[number]["id"];

export type AgendaRange = {
  view: AgendaView;
  /** Le jour qui porte la vue : le jour montré, un jour de la semaine, ou le 1er du mois. */
  anchor: string;
  /** Les jours affichés, dans l'ordre. En vue mois : des semaines entières, du lundi au dimanche. */
  days: string[];
  /** Ancres de la période d'avant et d'après. */
  previous: string;
  next: string;
  /** Ancre de la période qui contient aujourd'hui. */
  current: string;
  /** La période affichée contient aujourd'hui. */
  isCurrent: boolean;
};

function firstOfMonth(date: string): string {
  return `${date.slice(0, 7)}-01`;
}

/** Le 1er du mois, décalé de `months` mois. */
function shiftMonth(date: string, months: number): string {
  const year = Number(date.slice(0, 4));
  const month = Number(date.slice(5, 7)) - 1 + months;
  const y = year + Math.floor(month / 12);
  const m = ((month % 12) + 12) % 12;
  return `${String(y).padStart(4, "0")}-${String(m + 1).padStart(2, "0")}-01`;
}

export function parseAgendaView(value: string | undefined): AgendaView {
  return AGENDA_VIEWS.some((v) => v.id === value) ? (value as AgendaView) : "semaine";
}

/** La période affichée pour une vue et un jour demandé (une date invalide retombe sur aujourd'hui). */
export function agendaRange(view: AgendaView, requested: string | undefined, today: string): AgendaRange {
  const day = requested && isLocalDate(requested) ? requested : today;
  if (view === "jour") {
    return { view, anchor: day, days: [day], previous: addDays(day, -1), next: addDays(day, 1), current: today, isCurrent: day === today };
  }
  if (view === "mois") {
    const first = firstOfMonth(day);
    const nextFirst = shiftMonth(first, 1);
    const days: string[] = [];
    // Des semaines entières : le mois commence rarement un lundi.
    for (let d = startOfWeek(first); d < nextFirst; d = addDays(d, 7)) {
      for (let i = 0; i < 7; i++) days.push(addDays(d, i));
    }
    const current = firstOfMonth(today);
    return { view, anchor: first, days, previous: shiftMonth(first, -1), next: nextFirst, current, isCurrent: first === current };
  }
  const monday = startOfWeek(day);
  const current = startOfWeek(today);
  return {
    view,
    anchor: monday,
    days: Array.from({ length: 7 }, (_, i) => addDays(monday, i)),
    previous: addDays(monday, -7),
    next: addDays(monday, 7),
    current,
    isCurrent: monday === current,
  };
}

/** Les calendriers masqués demandés dans l'adresse (`sans=id,id`), limités à ceux qui existent. */
export function parseHiddenCalendars(value: string | undefined, known: readonly string[]): string[] {
  if (!value) return [];
  const asked = new Set(value.split(","));
  return known.filter((id) => asked.has(id));
}

/** Masque un calendrier affiché, ou réaffiche un calendrier masqué. */
export function toggleHidden(hidden: readonly string[], id: string): string[] {
  return hidden.includes(id) ? hidden.filter((h) => h !== id) : [...hidden, id];
}

/**
 * Adresse d'une vue. La vue 7 jours garde `?semaine=` (les liens déjà posés ailleurs dans SYLAS
 * continuent de marcher) ; la semaine en cours sans filtre reste `/agenda`.
 */
export function agendaHref(view: AgendaView, anchor: string | null, hidden: readonly string[] = []): string {
  const params = new URLSearchParams();
  if (view === "semaine") {
    if (anchor) params.set("semaine", anchor);
  } else {
    params.set("vue", view);
    if (anchor) params.set("jour", anchor);
  }
  if (hidden.length) params.set("sans", hidden.join(","));
  const query = params.toString();
  // Les virgules restent lisibles dans l'adresse.
  return query ? `/agenda?${query.replaceAll("%2C", ",")}` : "/agenda";
}
