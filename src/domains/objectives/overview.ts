import type { Queryable } from "../../lib/db";
import { LIFE_GOAL_LABELS } from "../halloffame/format";
import { listLifeGoals, type LifeGoal } from "../halloffame/goals";
import { listBooks, type Book } from "../inventory/books";
import { listGoals, type SportGoal } from "../sport/goals";
import { formatGoalValue, GOAL_METRIC_LABELS } from "../sport/progress";
import { careerCard, listCareerGoals, type CareerGoal } from "./career";
import { financeCard, listFinanceGoals, type FinanceGoal } from "./finance";
import { byAttention, formatNumber, paceOf, type ObjectiveCard, type Pace } from "./format";
import { learningCard, listLearning, type Learning } from "./learning";

/**
 * Objectifs réunis (ADR 0074) : ce que SYLAS sait déjà de chaque objectif,
 * lu là où il vit (Sport, objectifs de l'année, bibliothèque) et ramené à une
 * même carte. Rien n'est recopié : la page d'origine reste celle où
 * l'objectif se crée et se modifie.
 */
const DAY = new Intl.DateTimeFormat("fr-BE", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
const formatDay = (day: string) => DAY.format(new Date(`${day}T00:00:00Z`));

/** Un objectif atteint ou abandonné n'a plus de rythme à suivre : seul un objectif en cours se compare au temps écoulé. */
function paceFor(status: ObjectiveCard["status"], running: () => Pace | null): Pace | null {
  return status === "achieved" ? "done" : status === "abandoned" ? null : running();
}

/** La carte d'un objectif de sport : un volume mesuré sur sa période, ou une course datée. */
export function sportCard(goal: SportGoal, today: string): ObjectiveCard {
  const base = {
    id: goal.id,
    area: "sport" as const,
    title: goal.title,
    href: `/sport/objectifs/${goal.id}`,
    origin: "Sport",
    status: goal.status,
  };
  if (goal.kind === "volume" && goal.progress && goal.metric) {
    const percent = Math.round(goal.progress.ratio * 100);
    return {
      ...base,
      detail: `${formatGoalValue(goal.metric, goal.progress.value)} sur ${formatGoalValue(goal.metric, goal.progress.target)} ${GOAL_METRIC_LABELS[goal.metric]}`,
      percent,
      pace: paceFor(goal.status, () => paceOf(percent, goal.startsOn, goal.endsOn, today)),
      startsOn: goal.startsOn,
      endsOn: goal.endsOn,
    };
  }
  // Une course ne se mesure pas avant le jour J : on dit quand elle a lieu, ou qu'elle attend son résultat.
  const pace = paceFor(goal.status, () => (goal.raceOn && goal.raceOn < today ? "late" : null));
  const when = goal.raceOn ? (goal.countdown && goal.raceOn >= today ? goal.countdown.label : `le ${formatDay(goal.raceOn)}`) : "sans date";
  return {
    ...base,
    detail: `${goal.eventName ?? "Course"} · ${goal.status === "achieved" ? "résultat noté" : when}`,
    percent: goal.status === "achieved" ? 100 : null,
    pace,
    startsOn: goal.createdOn,
    endsOn: goal.raceOn,
  };
}

/** La carte d'un objectif de l'année : mesuré du 1er janvier au 31 décembre. */
export function lifeCard(goal: LifeGoal, today: string): ObjectiveCard {
  const unit = LIFE_GOAL_LABELS[goal.metric].unit;
  const start = `${goal.year}-01-01`;
  const end = `${goal.year}-12-31`;
  return {
    id: goal.id,
    area: "perso",
    title: goal.title,
    href: `/hall-of-fame/objectifs?annee=${goal.year}`,
    origin: `Année ${goal.year}`,
    detail: `${formatNumber(goal.value)} sur ${formatNumber(goal.target)}${unit ? ` ${unit}` : ""}`,
    percent: Math.round(goal.percent),
    pace: paceFor(goal.status, () => paceOf(goal.percent, start, end, today)),
    startsOn: start,
    endsOn: end,
    status: goal.status,
  };
}

export type ReadingYear = { year: number; books: Book[] };

export type Reading = {
  /** Livres lus, par année de fin de lecture, la plus récente d'abord. */
  years: ReadingYear[];
  /** Lus sans date de fin : ils ne comptent dans aucune année. */
  undated: Book[];
  reading: Book[];
  toRead: number;
};

/** La lecture d'après la bibliothèque : un livre compte l'année où Alex l'a noté « lu », à sa date de fin. */
export function readingFrom(books: readonly Book[]): Reading {
  const byYear = new Map<number, Book[]>();
  const undated: Book[] = [];
  for (const book of books) {
    if (book.status !== "read") continue;
    if (!book.finishedOn) {
      undated.push(book);
      continue;
    }
    const year = Number(book.finishedOn.slice(0, 4));
    byYear.set(year, [...(byYear.get(year) ?? []), book]);
  }
  const years = [...byYear.entries()]
    .sort((a, b) => b[0] - a[0])
    .map(([year, list]) => ({ year, books: list.sort((a, b) => b.finishedOn!.localeCompare(a.finishedOn!)) }));
  return {
    years,
    undated,
    reading: books.filter((b) => b.status === "reading"),
    toRead: books.filter((b) => b.status === "to_read").length,
  };
}

export type Objectives = {
  sport: SportGoal[];
  life: LifeGoal[];
  reading: Reading;
  learning: Learning[];
  career: CareerGoal[];
  finance: FinanceGoal[];
  /** Toutes les cartes, celles qui demandent de l'attention d'abord. */
  cards: ObjectiveCard[];
};

/** Tout ce que la page Objectifs montre : six sources (sport, année, livres, apprentissages, carrière, finance), quel que soit le nombre d'objectifs. */
export async function loadObjectives(db: Queryable, today: string): Promise<Objectives> {
  // L'une après l'autre : `db` peut être le client d'une transaction.
  const sport = await listGoals(db, today);
  const life = await listLifeGoals(db, {}, today);
  const books = await listBooks(db);
  const learning = await listLearning(db);
  const career = await listCareerGoals(db);
  const finance = await listFinanceGoals(db, today);
  const cards = [
    ...sport.map((g) => sportCard(g, today)),
    ...life.map((g) => lifeCard(g, today)),
    ...learning.flatMap((g) => learningCard(g, today) ?? []),
    ...career.map((g) => careerCard(g, today)),
    ...finance.map((g) => financeCard(g, today)),
  ].sort(byAttention);
  return { sport, life, reading: readingFrom(books), learning, career, finance, cards };
}
