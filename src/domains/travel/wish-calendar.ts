import { addDays, daysBetween } from "../../lib/time";
import type { WishDetails, WishSeason } from "./wish-compare";

/**
 * Atlas : un souhait comparé à l'agenda (pur, lu aussi par le navigateur).
 *
 * Un souhait qui vise une année (avec ou sans saison) désigne une période. On
 * y regarde les jours déjà pris — par un autre voyage daté, par un événement
 * de l'agenda qui dure plus d'une journée — et la plus longue suite de jours
 * libres. Si le souhait dit sa durée, on dit si elle y tient.
 *
 * C'est une estimation, et elle le dit : un rendez-vous d'une heure, un
 * anniversaire ou un jour férié ne « prennent » pas un jour ; rien n'est su
 * du travail ni des congés qui ne sont pas dans l'agenda. Sans année visée,
 * pas de période, donc pas de comparaison : un tiret, jamais « libre ».
 */
export type DayRange = { from: string; to: string };

const pad = (n: number) => String(n).padStart(2, "0");
const lastOfFebruary = (year: number) => ((year % 4 === 0 && year % 100 !== 0) || year % 400 === 0 ? 29 : 28);

/** Les mois d'une saison (saisons météorologiques, hémisphère nord). L'hiver d'une année commence en décembre de la précédente. */
const SEASON_WINDOW: Record<WishSeason, (year: number) => DayRange> = {
  winter: (y) => ({ from: `${y - 1}-12-01`, to: `${y}-02-${pad(lastOfFebruary(y))}` }),
  spring: (y) => ({ from: `${y}-03-01`, to: `${y}-05-31` }),
  summer: (y) => ({ from: `${y}-06-01`, to: `${y}-08-31` }),
  autumn: (y) => ({ from: `${y}-09-01`, to: `${y}-11-30` }),
};

/** La période qu'un souhait vise : sa saison de l'année dite, ou l'année entière ; null sans année. */
export function wishWindow(wish: Pick<WishDetails, "season" | "year">): DayRange | null {
  if (wish.year === null) return null;
  return wish.season ? SEASON_WINDOW[wish.season](wish.year) : { from: `${wish.year}-01-01`, to: `${wish.year}-12-31` };
}

export type WishCalendar =
  /** Pas d'année visée : rien à comparer. */
  | { state: "none" }
  /** La période visée est entièrement passée. */
  | { state: "past"; window: DayRange }
  | {
      state: "open";
      /** La période visée, à partir d'aujourd'hui si elle a commencé. */
      window: DayRange;
      days: number;
      /** Jours de la période déjà pris, comptés une fois. */
      takenDays: number;
      tripDays: number;
      /** null : l'agenda n'a pas été lu (module éteint). */
      eventDays: number | null;
      /** La plus longue suite de jours libres (la première, à égalité) ; null si tout est pris. */
      free: (DayRange & { days: number }) | null;
      /** La durée voulue tient dans cette suite ; null si le souhait ne dit pas sa durée. */
      fits: boolean | null;
    };

const length = (range: DayRange) => daysBetween(range.from, range.to) + 1;

/** Les jours de `ranges` qui tombent dans `window`, une fois chacun. */
function daysWithin(window: DayRange, ranges: readonly DayRange[]): Set<string> {
  const out = new Set<string>();
  for (const range of ranges) {
    if (range.to < range.from) continue;
    const from = range.from > window.from ? range.from : window.from;
    const to = range.to < window.to ? range.to : window.to;
    for (let day = from; day <= to; day = addDays(day, 1)) out.add(day);
  }
  return out;
}

export function compareWithCalendar(
  wish: Pick<WishDetails, "season" | "year" | "days">,
  today: string,
  busy: { trips: readonly DayRange[]; events: readonly DayRange[] | null },
): WishCalendar {
  const full = wishWindow(wish);
  if (!full) return { state: "none" };
  if (full.to < today) return { state: "past", window: full };
  const window = { from: full.from > today ? full.from : today, to: full.to };
  const trips = daysWithin(window, busy.trips);
  const events = busy.events ? daysWithin(window, busy.events) : null;
  const taken = new Set([...trips, ...(events ?? [])]);

  let free: (DayRange & { days: number }) | null = null;
  let runFrom: string | null = null;
  const close = (last: string) => {
    if (runFrom === null) return;
    const run = { from: runFrom, to: last, days: daysBetween(runFrom, last) + 1 };
    if (!free || run.days > free.days) free = run;
    runFrom = null;
  };
  for (let day = window.from; day <= window.to; day = addDays(day, 1)) {
    if (taken.has(day)) close(addDays(day, -1));
    else runFrom ??= day;
  }
  close(window.to);
  const found = free as (DayRange & { days: number }) | null;
  return {
    state: "open",
    window,
    days: length(window),
    takenDays: taken.size,
    tripDays: trips.size,
    eventDays: events ? events.size : null,
    free: found,
    fits: wish.days === null ? null : found !== null && found.days >= wish.days,
  };
}

/** La phrase courte du tableau : « tient · 31 j libres d'affilée », « ne tient pas · 6 j libres d'affilée », « période passée ». */
export function wishCalendarLabel(result: WishCalendar): string | null {
  if (result.state === "none") return null;
  if (result.state === "past") return "période passée";
  const run = result.free ? `${result.free.days} j libre${result.free.days > 1 ? "s" : ""} d'affilée` : "aucun jour libre";
  return result.fits === null ? run : `${result.fits ? "tient" : "ne tient pas"} · ${run}`;
}
