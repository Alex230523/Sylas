import { describe, expect, it } from "vitest";
import { addDays } from "@/lib/time";
import { buildWeek, dayColors, weekAdvice, type WeekEntry } from "@/domains/sport/week-plan";

// Semaine du lundi 28 décembre 2026 ; « aujourd'hui » est le mercredi 30.
const today = "2026-12-30";
let n = 0;
const entry = (day: string, state: WeekEntry["state"], section: WeekEntry["section"], more: Partial<WeekEntry> = {}): WeekEntry => ({
  id: `s${++n}`,
  state,
  section,
  name: section,
  day,
  time: "18:00",
  minutes: 60,
  hard: section === "salle",
  ...more,
});

describe("semaine jour par jour", () => {
  const entries = [
    entry("2026-12-28", "done", "salle"),
    entry("2026-12-28", "done", "course", { time: "07:00", minutes: 40 }),
    entry("2026-12-29", "missed", "course"),
    entry("2026-12-30", "pending", "salle"),
    entry("2026-12-31", "planned", "salle"),
    entry("2027-01-04", "planned", "salle"),
  ];
  const week = buildWeek("2026-12-28", entries, today);

  it("range les séances par jour et par heure, sans celles d'une autre semaine", () => {
    expect(week.days).toHaveLength(7);
    expect(week.days[0]!.entries.map((e) => e.section)).toEqual(["course", "salle"]);
    expect(week.days.flatMap((d) => d.entries)).toHaveLength(5);
    expect(week.days[2]).toMatchObject({ today: true, past: false });
  });

  it("un jour avec deux activités porte ses deux couleurs ; une séance manquée laisse le jour au repos", () => {
    expect(dayColors(week.days[0]!.sections)).toEqual(["course", "salle"]);
    expect(dayColors(week.days[3]!.sections)).toEqual(["salle"]);
    expect(week.days[1]).toMatchObject({ rest: true, sections: [] });
    expect(dayColors([])).toEqual([]);
  });

  it("compte les séances, le temps et les jours de repos", () => {
    expect(week.stats).toMatchObject({ total: 5, done: 2, pending: 1, missed: 1, plannedMinutes: 220, doneMinutes: 100 });
    expect(week.stats.restDays).toEqual(["2026-12-29", "2027-01-01", "2027-01-02", "2027-01-03"]);
    expect(week.stats.bySection).toEqual([
      { section: "course", count: 2 },
      { section: "salle", count: 3 },
    ]);
  });
});

describe("conseils de la semaine", () => {
  it("une séance manquée se reprend le premier jour libre à venir", () => {
    const missed = entry("2026-12-29", "missed", "course");
    const advice = weekAdvice({ entries: [missed, entry("2026-12-31", "planned", "salle")], today, readiness: null });
    expect(advice).toEqual([{ kind: "missed", entry: missed, days: ["2026-12-29"], shiftTo: "2027-01-01" }]);
  });

  it("forme basse et séance dure aujourd'hui : décaler, pas alléger ; une forme correcte ne dit rien", () => {
    const hard = entry(today, "planned", "salle");
    expect(weekAdvice({ entries: [hard], today, readiness: "low" })).toEqual([
      { kind: "low_readiness", entry: hard, days: [today], shiftTo: "2026-12-31" },
    ]);
    expect(weekAdvice({ entries: [hard], today, readiness: "fair" })).toEqual([]);
    expect(weekAdvice({ entries: [entry(today, "planned", "course", { hard: false })], today, readiness: "low" })).toEqual([]);
  });

  it("deux courses dures deux jours de suite : la seconde se décale", () => {
    const first = entry("2026-12-29", "done", "course", { hard: true });
    const second = entry(today, "planned", "course", { hard: true });
    expect(weekAdvice({ entries: [first, second], today, readiness: null })).toEqual([
      { kind: "hard_runs", entry: second, days: ["2026-12-29", today], shiftTo: "2026-12-31" },
    ]);
  });

  it("quatre jours de suite : la dernière séance dure à venir va au premier jour libre après la série", () => {
    const entries = [
      entry("2026-12-28", "done", "salle"),
      entry("2026-12-29", "done", "course", { hard: false }),
      entry(today, "planned", "salle"),
      entry("2026-12-31", "planned", "course", { hard: false }),
    ];
    const advice = weekAdvice({ entries, today, readiness: null });
    expect(advice).toHaveLength(1);
    expect(advice[0]).toMatchObject({ kind: "streak", entry: { id: entries[2]!.id }, shiftTo: "2027-01-01" });
    expect(advice[0]!.days).toEqual(["2026-12-28", "2026-12-29", today, "2026-12-31"]);
  });

  it("une série entièrement faite ne propose rien, et deux conseils ne visent pas le même jour libre", () => {
    const done = ["2026-12-27", "2026-12-28", "2026-12-29", today].map((d) => entry(d, "done", "salle"));
    expect(weekAdvice({ entries: done, today: "2026-12-30", readiness: null })).toEqual([]);
    const two = weekAdvice({
      entries: [entry("2026-12-28", "missed", "salle"), entry("2026-12-29", "missed", "course")],
      today,
      readiness: null,
    });
    expect(two.map((a) => a.shiftTo)).toEqual(["2026-12-31", "2027-01-01"]);
  });

  it("sans jour libre dans les sept jours, le conseil reste mais ne propose pas de date", () => {
    const full = Array.from({ length: 8 }, (_, i) => entry(addDays(today, i), "planned", "course", { hard: false }));
    const missed = entry("2026-12-29", "missed", "salle");
    expect(weekAdvice({ entries: [missed, ...full], today, readiness: null })[0]).toMatchObject({ kind: "missed", shiftTo: null });
  });
});
