import { describe, expect, it } from "vitest";
import { byAttention, elapsedPercent, expectedValue, paceOf, summarize, type ObjectiveCard } from "@/domains/objectives/format";
import { careerCard, careerFrames, type CareerGoal } from "@/domains/objectives/career";
import { budgetPace, financeCard, progressPercent, type FinanceGoal } from "@/domains/objectives/finance";
import { learningCard, type Learning } from "@/domains/objectives/learning";
import { formatMinutes, learningDetail, learningPercent } from "@/domains/objectives/learning-format";
import { readingFrom } from "@/domains/objectives/overview";
import { monthOf, paceGroup, previousMonth } from "@/domains/objectives/pilotage";
import type { Book } from "@/domains/inventory/books";

/** Objectifs réunis (ADR 0074) : le rythme, le résumé et la lecture, sans base. Titres fictifs. */
const card = (over: Partial<ObjectiveCard>): ObjectiveCard => ({
  id: "a",
  area: "perso",
  title: "Objectif fictif",
  href: "/objectifs",
  origin: "Année 2027",
  detail: "",
  percent: 0,
  pace: null,
  startsOn: null,
  endsOn: null,
  status: "active",
  ...over,
});

describe("rythme d'un objectif", () => {
  it("part de la période écoulée, bornée", () => {
    expect(elapsedPercent("2027-01-01", "2027-01-11", "2027-01-06")).toBe(50);
    expect(elapsedPercent("2027-01-01", "2027-01-11", "2026-12-01")).toBe(0);
    expect(elapsedPercent("2027-01-01", "2027-01-11", "2027-03-01")).toBe(100);
    // Une période d'un seul jour ne divise pas par zéro.
    expect(elapsedPercent("2027-01-01", "2027-01-01", "2027-01-01")).toBe(100);
  });

  it("en avance ou en retard au-delà de 5 points d'écart", () => {
    const at = (percent: number) => paceOf(percent, "2027-01-01", "2027-01-11", "2027-01-06");
    expect(at(56)).toBe("ahead");
    expect(at(55)).toBe("ahead");
    expect(at(54)).toBe("on_track");
    expect(at(45)).toBe("on_track");
    expect(at(44)).toBe("behind");
    expect(at(100)).toBe("done");
  });

  it("avant le début, après la fin, sans dates", () => {
    expect(paceOf(0, "2027-02-01", "2027-03-01", "2027-01-15")).toBe("upcoming");
    expect(paceOf(80, "2027-02-01", "2027-03-01", "2027-03-02")).toBe("late");
    expect(paceOf(100, "2027-02-01", "2027-03-01", "2027-03-02")).toBe("done");
    expect(paceOf(40, null, null, "2027-03-02")).toBeNull();
  });

  it("ce qu'il faudrait avoir atteint aujourd'hui", () => {
    expect(expectedValue(20, "2027-01-01", "2027-01-11", "2027-01-06")).toBe(10);
    expect(expectedValue(3, "2027-01-01", "2027-01-11", "2027-01-02")).toBe(0.3);
  });
});

describe("résumé et ordre", () => {
  const cards = [
    card({ id: "1", pace: "ahead" }),
    card({ id: "2", pace: "behind", endsOn: "2027-06-30" }),
    card({ id: "3", pace: "behind", endsOn: "2027-03-31" }),
    card({ id: "4", pace: "late" }),
    card({ id: "5", pace: null }),
    card({ id: "6", status: "achieved", pace: "done" }),
    card({ id: "7", status: "abandoned", pace: "behind" }),
  ];

  it("compte les objectifs en cours par rythme ; un abandonné ne compte nulle part", () => {
    expect(summarize(cards)).toEqual({ active: 5, achieved: 1, ahead: 1, onTrack: 0, behind: 2, late: 1 });
    expect(summarize([])).toEqual({ active: 0, achieved: 0, ahead: 0, onTrack: 0, behind: 0, late: 0 });
  });

  it("ce qui demande de l'attention d'abord, puis l'échéance la plus proche", () => {
    const active = cards.filter((c) => c.status === "active").sort(byAttention);
    expect(active.map((c) => c.id)).toEqual(["4", "3", "2", "5", "1"]);
  });
});

describe("lecture d'après la bibliothèque", () => {
  const book = (id: string, status: Book["status"], finishedOn: string | null) =>
    ({ id, title: `Livre ${id}`, status, finishedOn }) as Book;

  it("un livre lu compte l'année de sa date de fin ; sans date, dans aucune", () => {
    const reading = readingFrom([
      book("a", "read", "2027-02-10"),
      book("b", "read", "2027-05-01"),
      book("c", "read", "2026-12-31"),
      book("d", "read", null),
      book("e", "reading", null),
      book("f", "to_read", null),
      book("g", "to_read", null),
      // Une date de fin sur un livre qui n'est pas « lu » ne compte pas.
      book("h", "reading", "2027-01-05"),
    ]);
    expect(reading.years.map((y) => [y.year, y.books.map((b) => b.id)])).toEqual([
      [2027, ["b", "a"]],
      [2026, ["c"]],
    ]);
    expect(reading.undated.map((b) => b.id)).toEqual(["d"]);
    expect(reading.reading.map((b) => b.id)).toEqual(["e", "h"]);
    expect(reading.toRead).toBe(2);
  });
});

describe("apprendre", () => {
  const base: Learning = {
    id: "l",
    title: "Langue fictive",
    aim: null,
    kind: "skill",
    stage: "active",
    targetHours: null,
    startedOn: "2027-01-01",
    targetOn: "2027-01-11",
    finishedOn: null,
    manualMinutes: 0,
    focusMinutes: 0,
    minutes: 0,
    stepsDone: 0,
    stepsTotal: 0,
    nextStep: null,
    percent: null,
  };

  it("durées lisibles", () => {
    expect(formatMinutes(0)).toBe("0 min");
    expect(formatMinutes(45)).toBe("45 min");
    expect(formatMinutes(60)).toBe("1 h");
    expect(formatMinutes(95)).toBe("1 h 35");
    expect(formatMinutes(605)).toBe("10 h 05");
  });

  it("avancement : le temps sur la durée visée, sinon le plan, sinon rien", () => {
    expect(learningPercent({ targetHours: 10, minutes: 150, stepsDone: 0, stepsTotal: 4 })).toBe(25);
    expect(learningPercent({ targetHours: 1, minutes: 500, stepsDone: 0, stepsTotal: 0 })).toBe(100);
    expect(learningPercent({ targetHours: null, minutes: 500, stepsDone: 1, stepsTotal: 4 })).toBe(25);
    expect(learningPercent({ targetHours: null, minutes: 500, stepsDone: 0, stepsTotal: 0 })).toBeNull();
    expect(learningDetail({ targetHours: 10, minutes: 150, stepsDone: 1, stepsTotal: 4 })).toBe("2 h 30 sur 10 h · 1 sur 4 étapes");
    expect(learningDetail({ targetHours: null, minutes: 20, stepsDone: 0, stepsTotal: 0 })).toBe("20 min");
  });

  it("carte : rythme d'après le début et l'échéance ; la liste d'envies et les pauses n'en ont pas", () => {
    expect(learningCard({ ...base, stage: "wish" }, "2027-01-06")).toBeNull();
    expect(learningCard({ ...base, stage: "paused" }, "2027-01-06")).toBeNull();
    expect(learningCard({ ...base, percent: 20 }, "2027-01-06")).toMatchObject({
      area: "perso",
      origin: "Apprendre",
      href: "/objectifs/perso/apprendre/l",
      pace: "behind",
      status: "active",
    });
    // Rien à mesurer : pas de rythme inventé.
    expect(learningCard(base, "2027-01-06")).toMatchObject({ percent: null, pace: null });
    expect(learningCard({ ...base, stage: "done", percent: 100 }, "2027-01-06")).toMatchObject({ status: "achieved", pace: "done" });
    expect(learningCard({ ...base, stage: "dropped", percent: 20 }, "2027-03-06")).toMatchObject({ status: "abandoned", pace: null });
  });
});

describe("carrière", () => {
  const goal = (over: Partial<CareerGoal>): CareerGoal => ({
    id: "c",
    title: "Objectif fictif",
    notes: null,
    frame: "job",
    projectId: null,
    projectTitle: null,
    status: "active",
    startsOn: "2027-01-01",
    targetOn: "2027-01-11",
    achievedOn: null,
    target: null,
    value: 0,
    unit: null,
    percent: null,
    ...over,
  });

  it("cadres : « Mon emploi » toujours, un cadre par projet par nom, « Sans projet » à la fin", () => {
    expect(careerFrames([]).map((f) => f.key)).toEqual(["job"]);
    const frames = careerFrames([
      goal({ id: "1", frame: "project", projectId: "p2", projectTitle: "Zèbre fictif" }),
      goal({ id: "2" }),
      goal({ id: "3", frame: "project", projectId: "p1", projectTitle: "Atelier fictif" }),
      goal({ id: "4", frame: "project", projectId: "p2", projectTitle: "Zèbre fictif" }),
      goal({ id: "5", frame: "project" }),
    ]);
    expect(frames.map((f) => [f.title, f.goals.map((g) => g.id)])).toEqual([
      ["Mon emploi", ["2"]],
      ["Atelier fictif", ["3"]],
      ["Zèbre fictif", ["1", "4"]],
      ["Sans projet", ["5"]],
    ]);
  });

  it("carte : rythme avec une mesure ; sans mesure, seulement l'échéance passée", () => {
    expect(careerCard(goal({ target: 10, value: 2, unit: "clients", percent: 20 }), "2027-01-06")).toMatchObject({
      area: "carriere",
      origin: "Mon emploi",
      detail: "2 sur 10 clients",
      pace: "behind",
      href: "/objectifs/carriere#objectif-c",
    });
    expect(careerCard(goal({}), "2027-01-06")).toMatchObject({ percent: null, pace: null, detail: "pour le 11/01/2027" });
    expect(careerCard(goal({}), "2027-01-12").pace).toBe("late");
    expect(careerCard(goal({ targetOn: null }), "2027-01-12")).toMatchObject({ pace: null, detail: "sans mesure ni échéance" });
    expect(
      careerCard(goal({ frame: "project", projectTitle: "Atelier fictif", status: "achieved", percent: 100 }), "2027-01-06"),
    ).toMatchObject({
      origin: "Atelier fictif",
      pace: "done",
      status: "achieved",
    });
    expect(careerCard(goal({ status: "abandoned" }), "2027-02-01").pace).toBeNull();
  });
});

describe("finance", () => {
  const goal = (over: Partial<FinanceGoal>): FinanceGoal => ({
    id: "f",
    title: "Objectif fictif",
    notes: null,
    kind: "savings",
    status: "active",
    startsOn: "2027-01-01",
    targetOn: "2027-01-11",
    achievedOn: null,
    targetCents: 1_000_000,
    baselineCents: 200_000,
    manualCents: 360_000,
    propertyId: null,
    propertyName: null,
    accounts: [],
    source: "manual",
    currentCents: 360_000,
    ceilingCents: 1_000_000,
    breakdown: null,
    percent: 20,
    ...over,
  });

  it("part du chemin entre le départ et la cible", () => {
    expect(progressPercent(360_000, 200_000, 1_000_000)).toBe(20);
    expect(progressPercent(100_000, 200_000, 1_000_000)).toBe(0);
    expect(progressPercent(1_200_000, 200_000, 1_000_000)).toBe(100);
    // Parti au-dessus de la cible puis retombé : la part du montant visé.
    expect(progressPercent(800_000, 1_100_000, 1_000_000)).toBe(80);
  });

  it("budget : dans le budget, trop vite, dépassé ; jamais « en avance »", () => {
    // Le 16 janvier : la moitié du mois est passée.
    expect(budgetPace(40, "2027-01-16")).toEqual({ pace: "on_track", label: "Dans le budget" });
    expect(budgetPace(53, "2027-01-16")).toEqual({ pace: "on_track", label: "Dans le budget" });
    expect(budgetPace(70, "2027-01-16")).toEqual({ pace: "behind", label: "Trop vite" });
    expect(budgetPace(101, "2027-01-31")).toEqual({ pace: "behind", label: "Dépassé" });
    expect(budgetPace(100, "2027-12-31").pace).toBe("on_track");
  });

  it("cartes : épargne avec son rythme, budget avec son mot, rien d'inventé sans lecture", () => {
    expect(financeCard(goal({}), "2027-01-06")).toMatchObject({ area: "finance", origin: "Épargne visée", percent: 20, pace: "behind" });
    expect(financeCard(goal({}), "2027-01-06").detail).toMatch(/3\s600,00\s€ sur 10\s000,00\s€/);
    const budget = goal({
      kind: "budget",
      source: "budget",
      targetCents: null,
      ceilingCents: 120_000,
      currentCents: 150_000,
      percent: 125,
      targetOn: null,
    });
    expect(financeCard(budget, "2027-01-20")).toMatchObject({
      origin: "Budget à tenir",
      percent: 100,
      pace: "behind",
      paceLabel: "Dépassé",
    });
    expect(financeCard(goal({ kind: "budget", source: "budget", currentCents: null, percent: null }), "2027-01-20")).toMatchObject({
      percent: null,
      pace: null,
      detail: "pas de budget lu ce mois-ci",
    });
    expect(financeCard(goal({ kind: "net_worth", source: "net_worth", currentCents: null, percent: null }), "2027-01-20")).toMatchObject({
      pace: null,
      detail: "pas encore de comptes lus",
    });
    expect(financeCard(goal({ status: "achieved", percent: 100 }), "2027-01-20")).toMatchObject({ status: "achieved", pace: "done" });
  });
});

describe("pilotage", () => {
  it("groupes de rythme : l'échéance passée va avec le retard ; sans rythme, « sans mesure »", () => {
    const group = (pace: ObjectiveCard["pace"]) => paceGroup(card({ pace }));
    expect(group("behind")).toBe("watch");
    expect(group("late")).toBe("watch");
    expect(group("on_track")).toBe("on_track");
    expect(group("upcoming")).toBe("on_track");
    expect(group("ahead")).toBe("ahead");
    expect(group(null)).toBe("unmeasured");
  });

  it("mois d'un jour et mois précédent, janvier compris", () => {
    expect(monthOf("2027-03-16")).toBe("2027-03-01");
    expect(previousMonth("2027-03-31")).toBe("2027-02-01");
    expect(previousMonth("2027-01-05")).toBe("2026-12-01");
  });
});
