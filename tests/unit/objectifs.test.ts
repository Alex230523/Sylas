import { describe, expect, it } from "vitest";
import { byAttention, elapsedPercent, expectedValue, paceOf, summarize, type ObjectiveCard } from "@/domains/objectives/format";
import { readingFrom } from "@/domains/objectives/overview";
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
