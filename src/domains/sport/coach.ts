import { addDays, daysBetween, weekdayOf, zonedTimeToInstant } from "../../lib/time";
import { formatDistance, type Sport } from "./format";
import { sectionOf } from "./overview";
import type { WorkoutFact } from "./progress";
import { RUN_KINDS, type RunKind } from "./running";

/**
 * Conseils facultatifs (plan unique 44) : une semaine d'entraînement
 * PROPOSÉE, calculée sur place par des règles lisibles — jamais par une IA.
 * Le sport et la santé ne partent chez aucun fournisseur (ADR 0024, 0028) et
 * les données de Strava ne nourrissent jamais une IA (accord de l'API, § 5.3) :
 * aucune voie IA n'est conforme, le mode local est le seul.
 *
 * Fichier pur : on lui donne les jours, l'historique, les objectifs, les
 * séances autorisées et ce qui occupe déjà l'agenda ; il rend des
 * suggestions, chacune avec ses raisons, et la liste des données manquantes.
 * Rien n'est écrit : Alex modifie, vérifie, puis inscrit (`applyWeek`).
 */

export type CoachSection = "salle" | "course";

export type CoachRoutine = { id: string; name: string };
export type CoachRunTemplate = { id: string; name: string; kind: RunKind; minutes: number };
export type CoachGoal = {
  id: string;
  title: string;
  kind: "volume" | "race";
  sport: Sport | null;
  raceOn: string | null;
  raceDistanceM: number | null;
  eventName: string | null;
  /** Objectif de volume en retard sur son rythme. */
  behind: boolean;
};
export type Interval = { start: Date; end: Date };

export type CoachInput = {
  /** Le lundi de la semaine proposée. */
  weekStart: string;
  today: string;
  now: Date;
  /** Jours d'entraînement réglés (1 = lundi … 7 = dimanche) ; vide : non réglés. */
  trainingWeekdays: number[];
  /** Séances types, dans l'ordre de la rotation À PARTIR de la suivante. */
  routines: CoachRoutine[];
  runTemplates: CoachRunTemplate[];
  /** Objectifs en cours. */
  goals: CoachGoal[];
  /** Séances faites (au moins les quatre semaines avant `weekStart`, et celles de la semaine). */
  history: WorkoutFact[];
  /** Heures de début (HH:MM) des séances faites récemment, par section. */
  startTimes: { section: CoachSection; time: string }[];
  /** Séances déjà prévues cette semaine (étape 42) : elles comptent et ne se doublent pas. */
  planned: { date: string; section: string }[];
  /** Ce qui occupe l'agenda cette semaine (rendez-vous à l'heure, séances prévues comprises). */
  busy: Interval[];
  /** Séances autorisées par Alex pour cette proposition. */
  allowed: Record<CoachSection, boolean>;
};

export type Suggestion = {
  key: string;
  date: string;
  time: string;
  minutes: number;
  section: CoachSection;
  routineId: string | null;
  runTemplateId: string | null;
  runKind: RunKind | null;
  title: string;
  reasons: string[];
};

export type WeekProposal = {
  weekStart: string;
  suggestions: Suggestion[];
  /** Ce qui manque pour mieux proposer, dit en clair. */
  missing: string[];
  /** Ce que la proposition a décidé pour toute la semaine. */
  notes: string[];
  /** Séances visées cette semaine (déjà faites et prévues comprises). */
  target: number;
  /** Séances par semaine ces quatre dernières semaines ; null : aucun historique. */
  baseline: number | null;
  race: { title: string; on: string; daysAway: number; phase: RacePhase } | null;
};

export type RacePhase = "race-week" | "taper" | "build";

export const DEFAULT_TRAINING_WEEKDAYS = [1, 3, 5];
export const DEFAULT_TIME = "18:00";
export const ROUTINE_MINUTES = 60;
/** Reprise sans historique : des séances courtes. */
export const RESTART_MINUTES = 45;
const EARLIEST = "07:00";
const LATEST_START = "21:00";
const MARGIN_MINUTES = 15;

const DAY_LABEL = new Intl.DateTimeFormat("fr-BE", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
/** « lundi 21 décembre » (sans dépendre du fuseau du serveur). */
export const dayLabel = (date: string) => DAY_LABEL.format(new Date(`${date}T12:00:00Z`));

const toMinutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
const toTime = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;

/** L'heure habituelle d'une section : la médiane des débuts, au quart d'heure. */
export function usualTime(times: readonly string[]): string | null {
  if (!times.length) return null;
  const sorted = times.map(toMinutes).sort((a, b) => a - b);
  const median = sorted[Math.floor((sorted.length - 1) / 2)]!;
  return toTime(Math.round(median / 15) * 15);
}

/**
 * Un créneau libre ce jour-là : l'heure souhaitée, sinon plus tard par demi-heure
 * jusqu'à 21 h, sinon plus tôt depuis 7 h. 15 minutes de marge autour de
 * chaque rendez-vous ; jamais dans le passé.
 */
export function findSlot(date: string, preferred: string, minutes: number, busy: readonly Interval[], now: Date): string | null {
  const margin = MARGIN_MINUTES * 60_000;
  const free = (time: string) => {
    const start = zonedTimeToInstant(date, time);
    if (start <= now) return false;
    const end = new Date(start.getTime() + minutes * 60_000);
    return !busy.some((b) => b.start.getTime() < end.getTime() + margin && b.end.getTime() > start.getTime() - margin);
  };
  const want = toMinutes(preferred);
  const candidates: number[] = [];
  for (let m = want; m <= toMinutes(LATEST_START); m += 30) candidates.push(m);
  for (let m = toMinutes(EARLIEST); m < want; m += 30) candidates.push(m);
  return candidates.map(toTime).find(free) ?? null;
}

/** Des indices répartis sur une liste : 3 jours parmi 5 → le premier, le milieu, le dernier. */
function spread(count: number, length: number): number[] {
  if (count <= 0) return [];
  if (count >= length) return Array.from({ length }, (_, i) => i);
  if (count === 1) return [Math.floor((length - 1) / 2)];
  return [...new Set(Array.from({ length: count }, (_, i) => Math.round((i * (length - 1)) / (count - 1))))];
}

function racePhase(weekStart: string, raceOn: string): RacePhase {
  const days = daysBetween(weekStart, raceOn);
  if (days <= 6) return "race-week";
  if (days <= 13) return "taper";
  return "build";
}

type Kind = { section: "salle" } | { section: "course"; run: RunKind };

export function proposeWeek(input: CoachInput): WeekProposal {
  const missing: string[] = [];
  const notes: string[] = [];
  const week = Array.from({ length: 7 }, (_, i) => addDays(input.weekStart, i));
  const weekEnd = week[6]!;

  // 1. Jours d'entraînement.
  let weekdays = input.trainingWeekdays;
  const defaultDays = weekdays.length === 0;
  if (defaultDays) {
    weekdays = DEFAULT_TRAINING_WEEKDAYS;
    missing.push("Jours d'entraînement non réglés (Sport › Plan) : lundi, mercredi et vendredi par défaut.");
  }
  const trainingDays = week.filter((d) => weekdays.includes(weekdayOf(d) + 1));

  // 2. Base : les quatre semaines d'avant ; ce qui est déjà fait ou prévu cette semaine compte.
  const before = input.history.filter((f) => f.day >= addDays(input.weekStart, -28) && f.day < input.weekStart);
  const doneThisWeek = input.history.filter((f) => f.day >= input.weekStart && f.day <= weekEnd && f.day <= input.today);
  const empty = before.length === 0;
  const baseline = empty ? null : Math.round(before.length / 4);
  let target: number;
  if (baseline === null) {
    target = 2;
    missing.push("Aucune séance ces quatre dernières semaines : reprise prudente, deux séances courtes.");
  } else {
    target = baseline + 1;
    notes.push(
      `Ces quatre semaines : ${before.length} séance${before.length > 1 ? "s" : ""}, soit environ ${baseline} par semaine ; une de plus au plus.`,
    );
  }
  const behind = input.goals.filter((g) => g.kind === "volume" && g.behind);
  if (behind.length && baseline !== null) target += 1;

  // 3. Objectif de course le plus proche.
  const race =
    input.goals
      .filter((g): g is CoachGoal & { raceOn: string } => g.kind === "race" && g.raceOn !== null && g.raceOn >= input.weekStart)
      .sort((a, b) => a.raceOn.localeCompare(b.raceOn))[0] ?? null;
  const phase: RacePhase = race ? racePhase(input.weekStart, race.raceOn) : "build";
  const raceName = race ? `« ${race.eventName ?? race.title} »` : "";
  const blocked = new Map<string, string>();
  if (race && phase === "race-week") {
    target = Math.min(target, 2);
    blocked.set(addDays(race.raceOn, -1), "veille de la course");
    for (const d of week.filter((d) => d >= race.raceOn)) blocked.set(d, d === race.raceOn ? "jour de la course" : "récupération");
    notes.push(`${raceName} le ${dayLabel(race.raceOn)} : semaine allégée, footings courts, repos la veille et récupération ensuite.`);
  } else if (race && phase === "taper") {
    notes.push(`${raceName} dans ${daysBetween(input.today, race.raceOn)} jours : volume gardé, pas de sortie longue ni de fractionné.`);
  }

  target = Math.min(target, trainingDays.length);
  const already = doneThisWeek.length + input.planned.length;
  if (already) {
    notes.push(
      `Déjà ${doneThisWeek.length ? `${doneThisWeek.length} faite${doneThisWeek.length > 1 ? "s" : ""}` : ""}${doneThisWeek.length && input.planned.length ? " et " : ""}${input.planned.length ? `${input.planned.length} prévue${input.planned.length > 1 ? "s" : ""}` : ""} cette semaine : ${already > 1 ? "gardées et comptées" : "gardée et comptée"}.`,
    );
  }
  const taken = new Set([...doneThisWeek.map((f) => f.day), ...input.planned.map((p) => p.date)]);
  const available = trainingDays.filter((d) => d >= input.today && !taken.has(d) && !blocked.has(d));
  let count = Math.max(0, Math.min(target - already, available.length));
  if (already >= target && target > 0) {
    notes.push(
      `Ce qui est fait ou prévu suffit cette semaine (${target} séance${target > 1 ? "s" : ""} visée${target > 1 ? "s" : ""}) : rien de plus.`,
    );
  } else if (target - already > available.length) {
    notes.push(
      `Plus assez de jours d'entraînement libres cette semaine : ${available.length} séance${available.length > 1 ? "s" : ""} au plus.`,
    );
  }

  // 4. Mélange salle / course selon les objectifs, les séances autorisées et l'historique.
  const canRun = input.allowed.course && input.runTemplates.length > 0;
  const canLift = input.allowed.salle && input.routines.length > 0 && phase !== "race-week";
  const runningGoal = input.goals.some((g) => g.kind === "race" || g.sport === "running");
  if (input.allowed.course && !input.runTemplates.length) {
    missing.push(
      runningGoal
        ? "Aucun modèle de sortie : un objectif de course attend des sorties (Sport › Course, « Modèles de sortie »)."
        : "Aucun modèle de sortie (Sport › Course, « Modèles de sortie ») : pas de course proposée.",
    );
  }
  if (input.allowed.salle && !input.routines.length)
    missing.push("Aucune séance type dans la rotation (Sport › Plan) : pas de salle proposée.");
  if (!input.allowed.salle && !input.allowed.course) notes.push("Aucune séance autorisée : rien à proposer.");
  if (!canRun && !canLift) count = 0;
  let runs: number;
  if (!canRun) runs = 0;
  else if (!canLift) runs = count;
  else if (runningGoal) runs = Math.ceil(count / 2);
  else {
    const share = before.length ? before.filter((f) => sectionOf(f) === "course").length / before.length : 0;
    runs = Math.round(count * share);
  }
  const lifts = count - runs;

  // 5. Sortes de sortie : une longue et une de qualité au plus, le reste en footing.
  const longest = before
    .filter((f) => f.sport === "running")
    .reduce<WorkoutFact | null>((a, f) => ((f.distanceM ?? 0) > (a?.distanceM ?? 0) ? f : a), null);
  const runKinds: RunKind[] = [];
  if (runs > 0) {
    const wantsLong = phase === "build" && (runningGoal || runs >= 2);
    if (wantsLong) runKinds.push("long");
    if (runs - runKinds.length > 0 && !empty && phase !== "race-week" && runs >= 2)
      runKinds.unshift(phase === "taper" ? "tempo" : "intervals");
    while (runKinds.length < runs) runKinds.push("easy");
  }

  // 6. Jours répartis, puis sortes alternées (la longue en dernier, la qualité en premier).
  const days = spread(count, available.length).map((i) => available[i]!);
  const kinds: Kind[] = [];
  const longLast = runKinds[runKinds.length - 1] === "long";
  const otherRuns = longLast ? runKinds.slice(0, -1) : [...runKinds];
  let liftsLeft = lifts;
  for (let i = 0; i < days.length - (longLast ? 1 : 0); i++) {
    const previous = kinds.at(-1);
    const runNext = otherRuns.length > 0 && (liftsLeft === 0 || previous?.section !== "course");
    if (runNext) kinds.push({ section: "course", run: otherRuns.shift()! });
    else if (liftsLeft > 0) {
      kinds.push({ section: "salle" });
      liftsLeft--;
    } else if (otherRuns.length) kinds.push({ section: "course", run: otherRuns.shift()! });
  }
  if (longLast) kinds.push({ section: "course", run: "long" });

  // 7. Séance, heure et raisons.
  const usual: Record<CoachSection, string | null> = {
    salle: usualTime(input.startTimes.filter((t) => t.section === "salle").map((t) => t.time)),
    course: usualTime(input.startTimes.filter((t) => t.section === "course").map((t) => t.time)),
  };
  const sectionsUsed = new Set(kinds.map((k) => k.section));
  for (const s of sectionsUsed) {
    if (!usual[s]) missing.push(`Pas d'heure habituelle pour ${s === "salle" ? "la salle" : "la course"} : ${DEFAULT_TIME} par défaut.`);
  }
  const busy = [...input.busy];
  const suggestions: Suggestion[] = [];
  const spare = available.filter((d) => !days.includes(d));
  let rotation = 0;
  let behindNoted = false;
  kinds.forEach((kind, index) => {
    let date = days[index]!;
    const reasons: string[] = [defaultDays ? "Jour par défaut (lundi, mercredi, vendredi)." : "Jour d'entraînement réglé."];
    let routine: CoachRoutine | null = null;
    let template: CoachRunTemplate | null = null;
    let minutes: number;
    let title: string;
    if (kind.section === "salle") {
      routine = input.routines[rotation % input.routines.length]!;
      rotation++;
      minutes = empty ? RESTART_MINUTES : ROUTINE_MINUTES;
      title = routine.name;
      reasons.push(rotation === 1 ? `« ${routine.name} » : la suivante de la rotation.` : `« ${routine.name} » : la rotation continue.`);
    } else {
      template = input.runTemplates.find((t) => t.kind === kind.run) ?? null;
      if (!template) {
        // Sans le modèle voulu : un footing d'abord (jamais une séance dure à la place d'une sortie facile ou longue).
        const fallbackOrder: RunKind[] =
          phase === "race-week" ? ["easy"] : kind.run === "intervals" ? ["tempo", "easy"] : ["easy", "long", "tempo"];
        template = fallbackOrder.map((k) => input.runTemplates.find((t) => t.kind === k)).find(Boolean) ?? null;
        if (!template) {
          notes.push(`Pas de modèle « ${RUN_KINDS[kind.run]} » ni d'équivalent facile : pas de sortie le ${dayLabel(date)}.`);
          return;
        }
        reasons.push(`Pas de modèle « ${RUN_KINDS[kind.run]} » : « ${template.name} » à la place.`);
      }
      // Les raisons suivent la sortie réellement proposée, pas celle qui manquait.
      const run = template.kind;
      minutes = empty ? Math.min(template.minutes, RESTART_MINUTES) : template.minutes;
      title = template.name;
      if (run === "long") {
        reasons.push(
          `Sortie longue de la semaine${race ? ` : prépare ${raceName}${race.raceDistanceM ? ` (${formatDistance(race.raceDistanceM)})` : ""}` : ""}${longest ? ` ; plus longue sortie récente : ${formatDistance(longest.distanceM)}` : ""}.`,
        );
      } else if (run === "intervals" || run === "tempo") {
        reasons.push(
          phase === "taper"
            ? "Une séance d'allure, sans fatigue de trop avant la course."
            : "Une séance de qualité par semaine, loin de la sortie longue.",
        );
      } else if (race && phase === "race-week") {
        reasons.push(`Footing court : ${raceName} est dans ${daysBetween(date, race.raceOn)} jours.`);
      } else {
        reasons.push("Footing facile : du volume sans fatigue.");
      }
    }
    if (empty) reasons.push(`Courte (${minutes} min) : reprise sans historique récent.`);
    if (!behindNoted && behind.length && baseline !== null && behind.some((g) => !g.sport || sectionOfSport(g.sport) === kind.section)) {
      reasons.push(`Objectif « ${behind[0]!.title} » en retard : une séance de plus cette semaine.`);
      behindNoted = true;
    }
    // Heure : l'habituelle, ou la première libre autour ; sinon un autre jour libre.
    const preferred = usual[kind.section] ?? DEFAULT_TIME;
    let time = findSlot(date, preferred, minutes, busy, input.now);
    if (!time) {
      const other = spare.find((d) => findSlot(d, preferred, minutes, busy, input.now));
      if (!other) {
        notes.push(`Aucun créneau libre le ${dayLabel(date)} : « ${title} » n'est pas proposée.`);
        return;
      }
      spare.splice(spare.indexOf(other), 1);
      reasons.push(`Le ${dayLabel(date)} est plein dans l'agenda : déplacée au ${dayLabel(other)}.`);
      date = other;
      time = findSlot(date, preferred, minutes, busy, input.now)!;
    }
    if (time === preferred) reasons.push(usual[kind.section] ? `À ${time}, ton heure habituelle.` : `À ${time}, par défaut.`);
    else reasons.push(`${preferred} est pris dans l'agenda : à ${time}.`);
    const start = zonedTimeToInstant(date, time);
    busy.push({ start, end: new Date(start.getTime() + minutes * 60_000) });
    suggestions.push({
      key: `${date}-${index}`,
      date,
      time,
      minutes,
      section: kind.section,
      routineId: routine?.id ?? null,
      runTemplateId: template?.id ?? null,
      runKind: template?.kind ?? null,
      title,
      reasons,
    });
  });
  suggestions.sort((a, b) => (a.date === b.date ? a.time.localeCompare(b.time) : a.date.localeCompare(b.date)));

  return {
    weekStart: input.weekStart,
    suggestions,
    missing,
    notes,
    target,
    baseline,
    race: race ? { title: race.eventName ?? race.title, on: race.raceOn, daysAway: daysBetween(input.today, race.raceOn), phase } : null,
  };
}

function sectionOfSport(sport: Sport): CoachSection | null {
  if (sport === "running") return "course";
  // La calisthénie a sa propre section : un objectif de calisthénie en retard ne réclame pas une séance de salle.
  if (sport === "strength" || sport === "hiit") return "salle";
  return null;
}
