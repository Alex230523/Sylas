import { describe, expect, it } from "vitest";
import { allowanceProgress, crossedThreshold, metricChange, payoutsOfYear, sparkline, type AllowanceCap } from "@/domains/business/format";
import { habitCells } from "@/domains/journal/format";

const coach: AllowanceCap = { year: 2026, kind: "volunteer_coach", yearlyCapEur: 3233.91, dailyCapEur: 44.02, source: "test" };

describe("défraiements", () => {
  it("additionne l'année, compte les journées encore possibles et prévoit la date du plafond", () => {
    const entries = [
      ...Array.from({ length: 60 }, (_, i) => ({
        day: `2026-${String((i % 11) + 1).padStart(2, "0")}-${String((i % 27) + 1).padStart(2, "0")}`,
        amountEur: 44.02,
      })),
      { day: "2025-12-31", amountEur: 44.02 },
    ];
    const p = allowanceProgress(coach, entries, "2026-12-01");
    expect(p.days).toBe(60);
    expect(p.doneEur).toBe(2641.2);
    expect(p.leftEur).toBe(592.71);
    expect(p.daysLeft).toBe(13);
    expect(p.level).toBe("warning");
    expect(p.reachedOn).toBeNull(); // au rythme de l'année, le plafond n'est pas atteint avant le 31 décembre
  });

  it("annonce la date quand le rythme mène au plafond dans l'année", () => {
    const entries = Array.from({ length: 40 }, (_, i) => ({
      day: `2026-0${(i % 6) + 1}-${String((i % 28) + 1).padStart(2, "0")}`,
      amountEur: 44.02,
    }));
    const p = allowanceProgress(coach, entries, "2026-06-30");
    expect(p.level).toBe("ok");
    expect(p.reachedOn).toMatch(/^2026-/);
    expect(p.reachedOn! > "2026-06-30").toBe(true);
  });

  it("un régime sans plafond journalier donne une moyenne, pas des journées restantes", () => {
    const p = allowanceProgress(
      { ...coach, kind: "social_worker", yearlyCapEur: 7000, dailyCapEur: null },
      [{ day: "2026-03-01", amountEur: 100 }],
      "2026-03-02",
    );
    expect(p.daysLeft).toBeNull();
    expect(p.averageEur).toBe(100);
    expect(p.level).toBe("ok");
  });

  it("n'alerte qu'au passage d'un seuil, le plus haut s'il en franchit deux", () => {
    expect(crossedThreshold(1000, 700, 790)).toBeNull();
    expect(crossedThreshold(1000, 790, 810)).toBe(0.8);
    expect(crossedThreshold(1000, 810, 900)).toBeNull();
    expect(crossedThreshold(1000, 790, 960)).toBe(0.95);
  });
});

describe("versements", () => {
  it("brut, précompte et net de l'année, par nature", () => {
    const y = payoutsOfYear(
      [
        { kind: "royalties", paidOn: "2026-03-12", grossEur: 3000, withholdingRate: 0.15 },
        { kind: "dividend", paidOn: "2026-06-20", grossEur: 3000, withholdingRate: 0.3 },
        { kind: "royalties", paidOn: "2025-11-10", grossEur: 1000, withholdingRate: 0.15 },
      ],
      2026,
    );
    expect(y.grossEur).toBe(6000);
    expect(y.withheldEur).toBe(1350);
    expect(y.netEur).toBe(4650);
    expect(y.byKind.royalties).toEqual({ grossEur: 3000, withheldEur: 450 });
  });
});

describe("indicateurs du méga hub", () => {
  const points = [
    { day: "2026-11-10", value: 30 },
    { day: "2026-12-01", value: 40 },
    { day: "2026-12-15", value: 42 },
  ];
  it("compare la première et la dernière valeur de la période", () => {
    expect(metricChange(points, "2026-12-16", "1m")).toMatchObject({ percent: 5 });
    expect(metricChange(points, "2026-12-16", "1a")).toMatchObject({ percent: 40 });
  });
  it("ne dit rien quand il n'y a pas deux valeurs", () => {
    expect(metricChange(points, "2026-12-16", "7j")).toBeNull();
  });
  it("trace une courbe de deux points au moins", () => {
    expect(sparkline([1])).toBe("");
    expect(sparkline([1, 3]).split(" ")).toHaveLength(2);
  });
});

describe("historique des habitudes", () => {
  const daily = { frequency: "daily" as const, weekdays: [], timesPerWeek: null };
  it("une case par jour sur 14 jours, la dernière aujourd'hui", () => {
    const cells = habitCells(daily, new Set(["2026-12-16", "2026-12-14"]), "2026-12-16", "14j");
    expect(cells).toHaveLength(14);
    expect(cells.at(-1)).toMatchObject({ label: "16", state: "done" });
    expect(cells.at(-2)!.state).toBe("missed");
  });
  it("un jour non prévu n'est pas un échec", () => {
    const mondays = { frequency: "weekdays" as const, weekdays: [1], timesPerWeek: null };
    const cells = habitCells(mondays, new Set(), "2026-12-16", "14j");
    expect(cells.filter((c) => c.state === "missed")).toHaveLength(2);
    expect(cells.filter((c) => c.state === "off")).toHaveLength(12);
  });
  it("sur l'année, une case par mois avec son taux", () => {
    const done = new Set(Array.from({ length: 10 }, (_, i) => `2026-11-${String(i + 1).padStart(2, "0")}`));
    const cells = habitCells(daily, done, "2026-12-16", "annee");
    expect(cells).toHaveLength(12);
    expect(cells[0]!.label).toBe("janv.");
    expect(cells[10]).toMatchObject({ label: "nov.", state: "partial" });
    expect(Math.round(cells[10]!.rate! * 100)).toBe(33);
    expect(cells[11]!.state).toBe("missed");
  });
});
