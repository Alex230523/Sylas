import { pairKey } from "./overlaps";
import { addDays, localDate, localTime, startOfWeek, zonedParts, zonedTimeToInstant } from "./time";

/**
 * Calculs purs de la page « Aujourd'hui » (lot 14B) : le moment de la journée,
 * la prochaine chose, la semaine (conflits, journées chargées, échéances), les
 * bulles des projets et le « il y a un an ». Sans base ni React : la page les
 * appelle avec ce qu'elle a déjà lu, et les composants clients peuvent les importer.
 */

export const MOMENTS = ["matin", "journee", "soir"] as const;
export type Moment = (typeof MOMENTS)[number];

export const MOMENT_LABELS: Record<Moment, string> = { matin: "Matin", journee: "Journée", soir: "Soir" };

/** Le moment à Bruxelles : le matin jusqu'à midi, le soir à partir de 18 h. */
export function momentOf(date: Date): Moment {
  const hour = zonedParts(date).hour;
  if (hour < 12) return "matin";
  if (hour < 18) return "journee";
  return "soir";
}

/** Ce qui peut occuper le bandeau « Prochaine chose » : un rendez-vous ou une tâche à heure fixe. */
export type UpcomingItem = {
  id: string;
  title: string;
  start: string;
  end: string;
  kind: "event" | "task";
  href: string;
  /** Lieu d'un rendez-vous : le bandeau propose alors l'itinéraire. */
  location?: string | null;
};

/** Le salut du bloc du moment : le matin dit bonjour, le soir bonsoir, quelle que soit l'heure d'affichage. */
export function momentGreeting(moment: Moment): string {
  return moment === "soir" ? "Bonsoir" : "Bonjour";
}

/** Lien d'itinéraire (Plans d'Apple : l'iPhone et le Mac l'ouvrent directement). */
export function directionsUrl(location: string): string {
  return `https://maps.apple.com/?daddr=${encodeURIComponent(location.trim())}`;
}

/** La chose en cours, sinon la prochaine de la journée ; rien quand la journée est finie. */
export function nextUp(items: UpcomingItem[], now: Date): { item: UpcomingItem; ongoing: boolean } | null {
  const t = now.getTime();
  const sorted = [...items].sort((a, b) => a.start.localeCompare(b.start));
  const ongoing = sorted.find((i) => Date.parse(i.start) <= t && t < Date.parse(i.end));
  if (ongoing) return { item: ongoing, ongoing: true };
  const next = sorted.find((i) => Date.parse(i.start) > t);
  return next ? { item: next, ongoing: false } : null;
}

/** « dans 25 min », « dans 2 h 10 », « encore 40 min » : un compte à rebours lisible d'un coup d'œil. */
export function describeCountdown(target: Date, now: Date, ongoing: boolean): string {
  const minutes = Math.max(0, Math.round((target.getTime() - now.getTime()) / 60_000));
  const text =
    minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h${minutes % 60 ? ` ${String(minutes % 60).padStart(2, "0")}` : ""}`;
  if (ongoing) return `encore ${text}`;
  return minutes === 0 ? "maintenant" : `dans ${text}`;
}

/** « 16:40 » → « 16 h 40 », « 09:00 » → « 9 h » : l'heure comme on la dit. */
export function spokenTime(date: Date): string {
  const [h, m] = localTime(date).split(":");
  return m === "00" ? `${Number(h)} h` : `${Number(h)} h ${m}`;
}

/**
 * La ligne du trajet dans le bandeau (plan unique 08) : départ, moyen, durée, d'après un train réel
 * (iRail). Le retard annoncé décale le départ. Rien d'inventé : sans train, pas de ligne.
 */
export function describeDeparture(trip: { departure: string; departureDelay: number; durationMinutes: number; train: string | null }): {
  leaveAt: Date;
  text: string;
} {
  const leaveAt = new Date(Date.parse(trip.departure) + trip.departureDelay * 60_000);
  const duration =
    trip.durationMinutes < 60
      ? `${trip.durationMinutes} min`
      : `${Math.floor(trip.durationMinutes / 60)} h${trip.durationMinutes % 60 ? ` ${String(trip.durationMinutes % 60).padStart(2, "0")}` : ""}`;
  return { leaveAt, text: `Pars à ${spokenTime(leaveAt)} · ${trip.train ? `train ${trip.train}` : "train"} · ${duration}` };
}

/**
 * Les trois points saillants du briefing (plan unique 08) : ses puces s'il en a, sinon ses phrases,
 * sans la phrase d'accueil. Le texte entier reste lisible juste dessous.
 */
export function briefingHighlights(content: string, max = 3): string[] {
  const lines = content
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
  const bullets = lines.filter((l) => /^[-•*]\s+/.test(l)).map((l) => l.replace(/^[-•*]\s+/, ""));
  if (bullets.length) return bullets.slice(0, max);
  const sentences = lines
    .join(" ")
    // Une phrase finit par . ! ? ou … suivi d'une majuscule (« 9 h 30. Le budget… ») ; « M. Dupont » reste entier.
    .split(/(?<=[^A-Z][.!?…])\s+(?=[«"A-ZÀ-ÖØ-Þ])/)
    .map((x) => x.trim())
    .filter(Boolean);
  return sentences.filter((x) => !/^(bonjour|bonsoir|salut)\b/i.test(x)).slice(0, max);
}

/** Durée d'écoute d'un texte lu à voix haute (environ 150 mots par minute), arrondie à la minute, une au moins. */
export function listenMinutes(text: string): number {
  const words = text.trim().split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.round(words / 150));
}

/** Minuit est passé depuis l'affichage : la page montre la veille et doit être relue (sans recharger). */
export function dayChanged(renderedAt: string, now: Date): boolean {
  return localDate(new Date(renderedAt)) !== localDate(now);
}

export type WeekEvent = {
  id: string;
  title: string;
  start: Date;
  end: Date;
  allDay: boolean;
  cancelled?: boolean;
  contextId: string | null;
  contextColor: string | null;
  /** Un rendez-vous de vacances : lecture seule, avec un lien vers son séjour dans Vacances (plan unique 03). */
  vacationHref?: string;
  /** La clé de l'occurrence (`slotKey`), pour reconnaître un chevauchement accepté (plan unique 15). */
  slotKey?: string;
  /** L'événement de l'agenda (plan unique 16) : sans lui, la proposition ne peut rien déplacer. */
  eventId?: string;
  /**
   * Pourquoi ce rendez-vous ne se déplace pas d'ici (plan unique 16) : une série, un calendrier en
   * lecture seule, une tâche planifiée, ou un envoi vers Apple Calendar en échec ou en conflit — ce
   * dernier se règle dans l'agenda, jamais par une proposition.
   */
  lock?: MoveLock | null;
  /** Une séance de sport ou une habitude : c'est elle qui bouge la première (plan unique 15). */
  flexible?: boolean;
};

export type MoveLock = "recurring" | "readonly" | "task" | "sync";

export type WeekDeadline = { id: string; title: string; dueOn: string; contextId: string | null; contextColor: string | null };

export type WeekDay = {
  day: string;
  events: WeekEvent[];
  deadlines: WeekDeadline[];
  /** Paires de rendez-vous qui se chevauchent ce jour-là (titres). */
  conflicts: [string, string][];
  /** Les rendez-vous pris dans un chevauchement (`WeekEvent.id`), encadrés dans la colonne (plan unique 16). */
  conflictIds: string[];
  busyMinutes: number;
  loaded: boolean;
};

/** Au-delà de six heures de rendez-vous, ou de cinq rendez-vous, la journée est chargée. */
export const LOADED_MINUTES = 6 * 60;
export const LOADED_EVENTS = 5;

/**
 * Rendez-vous à heure fixe qui se chevauchent (un rendez-vous annulé ne gêne personne). Une paire
 * qu'Alex a gardée (« Garder les deux cette fois », plan unique 15) n'en est plus un.
 */
export function findConflicts(events: WeekEvent[], accepted: ReadonlySet<string> = new Set()): [WeekEvent, WeekEvent][] {
  const timed = events.filter((e) => !e.allDay && !e.cancelled).sort((a, b) => a.start.getTime() - b.start.getTime());
  const pairs: [WeekEvent, WeekEvent][] = [];
  for (let i = 0; i < timed.length; i++) {
    for (let j = i + 1; j < timed.length; j++) {
      if (timed[j]!.start.getTime() >= timed[i]!.end.getTime()) break;
      const [a, b] = [timed[i]!.slotKey, timed[j]!.slotKey];
      if (a && b && accepted.has(pairKey(a, b))) continue;
      pairs.push([timed[i]!, timed[j]!]);
    }
  }
  return pairs;
}

/** Les sept jours à partir de `from` (aujourd'hui sur la page Aujourd'hui), avec leurs rendez-vous, échéances, conflits et charge. */
export function weekOverview(
  from: string,
  events: WeekEvent[],
  deadlines: WeekDeadline[],
  accepted: ReadonlySet<string> = new Set(),
): WeekDay[] {
  return Array.from({ length: 7 }, (_, i) => addDays(from, i)).map((day) => {
    const dayEvents = events
      .filter((e) => (e.allDay ? localDate(e.start) <= day && day < localDate(e.end) : localDate(e.start) === day))
      .sort((a, b) => Number(b.allDay) - Number(a.allDay) || a.start.getTime() - b.start.getTime());
    const timed = dayEvents.filter((e) => !e.allDay && !e.cancelled);
    const busyMinutes = Math.round(timed.reduce((n, e) => n + (e.end.getTime() - e.start.getTime()) / 60_000, 0));
    const pairs = findConflicts(dayEvents, accepted);
    return {
      day,
      events: dayEvents,
      deadlines: deadlines.filter((d) => d.dueOn === day),
      conflicts: pairs.map(([a, b]) => [a.title, b.title] as [string, string]),
      conflictIds: [...new Set(pairs.flatMap(([a, b]) => [a.id, b.id]))],
      busyMinutes,
      loaded: busyMinutes >= LOADED_MINUTES || timed.length >= LOADED_EVENTS,
    };
  });
}

export type BubbleTask = { contextId: string | null; status: string; dueOn: string | null; plannedOn: string | null };
export type BubbleEvent = { contextId: string | null; start: Date; cancelled?: boolean };

/**
 * Les bulles d'un projet, comme Alex les a définies : rouge = à faire aujourd'hui
 * (ou en retard), jaune = à faire mais pas urgent, bleu = rendez-vous du projet
 * d'ici la fin de la semaine, vert = rien en rouge ni en jaune.
 */
export type Bubbles = { red: number; yellow: number; blue: number; ok: boolean };

const OPEN = new Set(["todo", "in_progress"]);

export function projectBubbles(
  contextId: string,
  tasks: BubbleTask[],
  events: BubbleEvent[],
  today: string,
  now: Date,
  weekEnd: string,
): Bubbles {
  let red = 0;
  let yellow = 0;
  for (const t of tasks) {
    if (t.contextId !== contextId || !OPEN.has(t.status)) continue;
    const day = [t.dueOn, t.plannedOn].filter((d): d is string => Boolean(d)).sort()[0];
    if (day && day <= today) red++;
    else yellow++;
  }
  const blue = events.filter(
    (e) => e.contextId === contextId && !e.cancelled && e.start.getTime() >= now.getTime() && localDate(e.start) <= weekEnd,
  ).length;
  return { red, yellow, blue, ok: red === 0 && yellow === 0 };
}

/** Ce qui s'est passé il y a un an, à trois jours près (un trophée, un souvenir daté). */
export function yearAgo<T extends { on: string }>(entries: T[], today: string, windowDays = 3): T[] {
  const [y, m, d] = today.split("-");
  // Le 29 février n'existe pas tous les ans : on retombe sur le 28.
  const anniversary = m === "02" && d === "29" ? `${Number(y) - 1}-02-28` : `${Number(y) - 1}-${m}-${d}`;
  const from = addDays(anniversary, -windowDays);
  const to = addDays(anniversary, windowDays);
  return entries.filter((e) => e.on >= from && e.on <= to);
}

/**
 * Une proposition pour le premier conflit à venir de la semaine (maquette du
 * 15 décembre, « SYLAS propose » ; plan unique 16). Elle nomme le rendez-vous
 * à déplacer et un créneau précis où il tient entier : le jour le moins chargé
 * d'ici dimanche, à la même heure si elle est libre, sinon au premier
 * créneau libre entre 8 h et 20 h ; à défaut, plus tard le jour même. Une
 * séance de sport ou une habitude bouge avant un rendez-vous, et une série, un
 * calendrier en lecture seule ou un envoi en conflit ne bougent jamais d'ici.
 * Un conflit dont le second rendez-vous a déjà commencé ne se règle plus, et
 * une proposition qu'Alex a ignorée (`dismissed`, clés de paire) laisse la
 * place à la suivante. SYLAS ne déplace rien lui-même : Alex clique.
 */
export type SuggestedMove = {
  eventId: string;
  title: string;
  /** Le créneau proposé, en heure locale (la forme de `PATCH /api/calendar/events/:id`). */
  date: string;
  startTime: string;
  endTime: string;
  start: string;
  end: string;
};

export type ConflictSuggestion = {
  day: string;
  first: string;
  second: string;
  /** La paire (`pairKey`), pour « ignorer » ou « accepter ce chevauchement » ; nulle sans clés d'occurrence. */
  key: string | null;
  firstKey: string | null;
  secondKey: string | null;
  /** L'heure du chevauchement. */
  at: string;
  freeDay: string | null;
  move: SuggestedMove | null;
  /** Pourquoi aucun des deux ne se déplace d'ici, quand c'est le cas. */
  locked: MoveLock | "no-slot" | null;
};

/** Heures où une proposition peut poser un rendez-vous, et le pas des créneaux essayés. */
export const SUGGEST_FROM = 8 * 60;
export const SUGGEST_UNTIL = 20 * 60;
const SUGGEST_STEP = 30;

const movable = (e: WeekEvent) => Boolean(e.eventId) && !e.lock && !e.allDay && !e.cancelled && localDate(e.start) === localDate(e.end);
const hhmm = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
const minutesOf = (date: Date) => {
  const [h, m] = localTime(date).split(":").map(Number);
  return h! * 60 + m!;
};

/** Le premier créneau libre de `day` pour `event` (même durée), ou rien. */
export function freeSlotOn(day: WeekDay, event: WeekEvent, now: Date): SuggestedMove | null {
  const duration = Math.round((event.end.getTime() - event.start.getTime()) / 60_000);
  if (duration <= 0 || duration > SUGGEST_UNTIL - SUGGEST_FROM) return null;
  const others = day.events.filter((e) => !e.allDay && !e.cancelled && e.id !== event.id && e.eventId !== event.eventId);
  const preferred = minutesOf(event.start);
  const tries = [preferred];
  for (let m = SUGGEST_FROM; m + duration <= SUGGEST_UNTIL; m += SUGGEST_STEP) if (m !== preferred) tries.push(m);
  for (const from of tries) {
    if (from < SUGGEST_FROM || from + duration > SUGGEST_UNTIL) continue;
    const start = zonedTimeToInstant(day.day, hhmm(from));
    const end = new Date(start.getTime() + duration * 60_000);
    // Un quart d'heure de marge : proposer un créneau qui commence dans deux minutes n'aide personne.
    if (start.getTime() < now.getTime() + 15 * 60_000) continue;
    if (localDate(end) !== day.day) continue;
    if (others.some((o) => o.start.getTime() < end.getTime() && start.getTime() < o.end.getTime())) continue;
    return {
      eventId: event.eventId!,
      title: event.title,
      date: day.day,
      startTime: localTime(start),
      endTime: localTime(end),
      start: start.toISOString(),
      end: end.toISOString(),
    };
  }
  return null;
}

export function conflictSuggestion(
  week: WeekDay[],
  today: string,
  now: Date,
  accepted: ReadonlySet<string> = new Set(),
  dismissed: ReadonlySet<string> = new Set(),
): ConflictSuggestion | null {
  let found: { day: WeekDay; pair: [WeekEvent, WeekEvent] } | null = null;
  for (const d of week) {
    if (d.day < today) continue;
    const pair = findConflicts(d.events, accepted).find(
      ([a, b]) => b.start.getTime() > now.getTime() && !(a.slotKey && b.slotKey && dismissed.has(pairKey(a.slotKey, b.slotKey))),
    );
    if (pair) {
      found = { day: d, pair };
      break;
    }
  }
  if (!found) return null;
  const { day, pair } = found;
  const [first, second] = pair;
  const candidates = week
    .filter((d) => d.day > today && d.day !== day.day && !d.loaded && d.conflicts.length === 0)
    .sort((a, b) => a.busyMinutes - b.busyMinutes || a.day.localeCompare(b.day));
  // Le rendez-vous qui bouge : une activité flexible d'abord, sinon le second (celui qui arrive par-dessus).
  const movers = [second, first].filter(movable).sort((a, b) => Number(Boolean(b.flexible)) - Number(Boolean(a.flexible)));
  let move: SuggestedMove | null = null;
  for (const mover of movers) {
    for (const d of [...candidates, day]) {
      move = freeSlotOn(d, mover, now);
      if (move) break;
    }
    if (move) break;
  }
  const locked = move ? null : movers.length ? "no-slot" : (second.lock ?? first.lock ?? "readonly");
  const overlapStart = second.start.getTime() > first.start.getTime() ? second.start : first.start;
  return {
    day: day.day,
    first: first.title,
    second: second.title,
    key: first.slotKey && second.slotKey ? pairKey(first.slotKey, second.slotKey) : null,
    firstKey: first.slotKey ?? null,
    secondKey: second.slotKey ?? null,
    at: localTime(overlapStart),
    freeDay: move ? (move.date === day.day ? null : move.date) : (candidates[0]?.day ?? null),
    move,
    locked,
  };
}

// ── Santé et sport : séances et course par période ─────────────────────

export const SPORT_PERIODS = ["semaine", "mois", "annee"] as const;
export type SportPeriod = (typeof SPORT_PERIODS)[number];
export const SPORT_PERIOD_LABELS: Record<SportPeriod, string> = { semaine: "Semaine", mois: "Mois", annee: "Année" };

/** Une barre : sa clé (début de la période), son libellé court et sa valeur. */
export type SportBucket = { key: string; label: string; value: number };
export type SportSeries = { sessions: SportBucket[]; runKm: SportBucket[] };

const SHORT_MONTHS = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];

/** Les débuts de période, du plus ancien au plus récent (celui d'aujourd'hui en dernier). */
export function periodStarts(today: string, period: SportPeriod): { key: string; label: string; next: string }[] {
  if (period === "semaine") {
    const monday = startOfWeek(today);
    return Array.from({ length: 8 }, (_, i) => {
      const key = addDays(monday, (i - 7) * 7);
      const [, m, d] = key.split("-").map(Number);
      return { key, label: `${d} ${SHORT_MONTHS[m! - 1]}`, next: addDays(key, 7) };
    });
  }
  const [year, month] = today.split("-").map(Number) as [number, number];
  if (period === "mois") {
    return Array.from({ length: 12 }, (_, i) => {
      const index = year * 12 + (month - 1) + (i - 11);
      const y = Math.floor(index / 12);
      const m = (index % 12) + 1;
      const nextIndex = index + 1;
      const key = `${y}-${String(m).padStart(2, "0")}-01`;
      const next = `${Math.floor(nextIndex / 12)}-${String((nextIndex % 12) + 1).padStart(2, "0")}-01`;
      // Janvier porte l'année : douze mois glissants en couvrent deux.
      return { key, label: m === 1 ? `janv. ${String(y).slice(2)}` : SHORT_MONTHS[m - 1]!, next };
    });
  }
  return Array.from({ length: 5 }, (_, i) => {
    const y = year - 4 + i;
    return { key: `${y}-01-01`, label: String(y), next: `${y + 1}-01-01` };
  });
}

/**
 * Séances faites et kilomètres courus, par semaine (8), par mois (12) ou par
 * année (5), d'après les jours des séances. La période en cours est la dernière.
 */
export function sportSeries(
  workouts: readonly { day: string; sport: string; distanceM: number | null }[],
  today: string,
  period: SportPeriod,
): SportSeries {
  const starts = periodStarts(today, period);
  const within = (s: { key: string; next: string }) => workouts.filter((w) => w.day >= s.key && w.day < s.next && w.day <= today);
  return {
    sessions: starts.map((s) => ({ key: s.key, label: s.label, value: within(s).length })),
    runKm: starts.map((s) => ({
      key: s.key,
      label: s.label,
      value: Math.round(within(s).reduce((n, w) => n + (w.sport === "running" ? (w.distanceM ?? 0) : 0), 0) / 100) / 10,
    })),
  };
}

export type SportWeekMark = "done" | "planned" | "missed" | "rest";
export type SportWeekDay = { day: string; today: boolean; gym: SportWeekMark; run: SportWeekMark };
export type SportWeek = {
  days: SportWeekDay[];
  gymDone: number;
  /** Nombre de jours d'entraînement par semaine ; null sans jour fixe. */
  gymTarget: number | null;
  runKm: number;
  runs: number;
  /** La semaine d'avant, entière (du lundi au dimanche) : pour dire le progrès d'une semaine à l'autre. */
  previous: { gymDone: number; runKm: number; runs: number };
  /** Semaines d'affilée avec au moins une séance (salle ou course) ; la semaine en cours ne casse pas la série tant qu'elle est vide. */
  streakWeeks: number;
};

/**
 * La semaine de sport en cours, du lundi au dimanche (bloc « Santé et sport », style Givre) :
 * pour la salle et pour la course, ce qui est fait, prévu, manqué ou au repos chaque jour.
 * « Prévu » et « manqué » n'existent que pour la salle, qui a ses jours fixes
 * (`trainingWeekdays`, 1 = lundi) ; une course n'a pas de jour prévu.
 */
export function sportWeek(
  workouts: readonly { day: string; sport: string; distanceM: number | null; gym: boolean }[],
  today: string,
  trainingWeekdays: readonly number[],
): SportWeek {
  const monday = startOfWeek(today);
  const inWeek = workouts.filter((w) => w.day >= monday && w.day <= today);
  const gymDays = new Set(inWeek.filter((w) => w.gym).map((w) => w.day));
  const runs = inWeek.filter((w) => w.sport === "running");
  const runDays = new Set(runs.map((w) => w.day));
  const days = Array.from({ length: 7 }, (_, i) => {
    const day = addDays(monday, i);
    const training = trainingWeekdays.includes(i + 1);
    const gym: SportWeekMark = gymDays.has(day) ? "done" : !training ? "rest" : day < today ? "missed" : "planned";
    return { day, today: day === today, gym, run: runDays.has(day) ? ("done" as const) : ("rest" as const) };
  });
  const lastMonday = addDays(monday, -7);
  const lastWeek = workouts.filter((w) => w.day >= lastMonday && w.day < monday);
  const lastRuns = lastWeek.filter((w) => w.sport === "running");
  // Les semaines où il s'est passé quelque chose, repérées par leur lundi.
  const activeWeeks = new Set(workouts.filter((w) => w.day <= today && (w.gym || w.sport === "running")).map((w) => startOfWeek(w.day)));
  let streakWeeks = 0;
  for (let week = activeWeeks.has(monday) ? monday : lastMonday; activeWeeks.has(week); week = addDays(week, -7)) streakWeeks++;
  return {
    days,
    gymDone: gymDays.size,
    gymTarget: trainingWeekdays.length || null,
    runKm: Math.round(runs.reduce((n, w) => n + (w.distanceM ?? 0), 0) / 100) / 10,
    runs: runs.length,
    previous: {
      gymDone: new Set(lastWeek.filter((w) => w.gym).map((w) => w.day)).size,
      runKm: Math.round(lastRuns.reduce((n, w) => n + (w.distanceM ?? 0), 0) / 100) / 10,
      runs: lastRuns.length,
    },
    streakWeeks,
  };
}

/** Mots qui désignent la même habitude dans un titre d'agenda (« Running » pour « Course 20 min »). */
const HABIT_SYNONYMS: Record<string, string[]> = {
  course: ["course", "running", "run", "jogging", "footing"],
  salle: ["salle", "basic-fit", "basicfit", "basic fit", "gym", "muscu", "musculation"],
  meditation: ["meditation", "mediter", "respiration"],
  lecture: ["lecture", "lire", "livre"],
  sommeil: ["sommeil", "dormir", "coucher"],
};

function normalize(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

/**
 * L'habitude qu'un rendez-vous de l'agenda fait (« Méditation » à 7 h →
 * l'habitude « Méditation 15 min ») : le premier mot de l'habitude, ou l'un de
 * ses synonymes, ouvre le titre du rendez-vous. Rien si plusieurs habitudes
 * conviennent : mieux vaut aucun lien qu'un faux.
 */
export function habitForEvent<H extends { name: string }>(title: string, habits: readonly H[]): H | null {
  const event = normalize(title);
  const matches = habits.filter((h) => {
    const head = normalize(h.name).split(/[\s\d]+/)[0] ?? "";
    if (head.length < 4) return false;
    const words = HABIT_SYNONYMS[head] ?? [head];
    return words.some((w) => event === w || event.startsWith(`${w} `) || event.startsWith(`${w} :`) || event.startsWith(`${w}-`));
  });
  return matches.length === 1 ? matches[0]! : null;
}

/**
 * Plan unique 27 : quel périmètre des Finances montrer pour une casquette : aucun filtre → le premier ; une casquette (ou sa mère)
 * qui a un budget → le sien ; sinon `null` (« pas de budget pour cette casquette »).
 */
export function perimeterFor(hat: string, ids: readonly string[], parents: Readonly<Record<string, string>> = {}): string | null {
  if (!hat) return ids[0] ?? null;
  if (ids.includes(hat)) return hat;
  const parent = parents[hat];
  return parent && ids.includes(parent) ? parent : null;
}
