import { describe, expect, it } from "vitest";
import {
  autoRuleMet,
  autoRuleSchema,
  completionRate,
  describeAutoRule,
  describeFrequency,
  describeStreak,
  entryTitle,
  habitStreak,
  isScheduledOn,
  longDay,
  moodLabel,
  weekCount,
  type HabitSchedule,
} from "@/domains/journal/format";

/** Fonctions pures du journal et des habitudes (lot 5). 2026-12-03 est un jeudi. */
const daily: HabitSchedule = { frequency: "daily", weekdays: [], timesPerWeek: null };
const gymDays: HabitSchedule = { frequency: "weekdays", weekdays: [1, 4], timesPerWeek: null };
const thrice: HabitSchedule = { frequency: "weekly", weekdays: [], timesPerWeek: 3 };

describe("habitudes", () => {
  it("décrit la fréquence et sait quels jours comptent", () => {
    expect(describeFrequency(daily)).toBe("chaque jour");
    expect(describeFrequency(gymDays)).toBe("lun., jeu.");
    expect(describeFrequency(thrice)).toBe("3 fois par semaine");
    expect(isScheduledOn(gymDays, "2026-12-03")).toBe(true);
    expect(isScheduledOn(gymDays, "2026-12-02")).toBe(false);
    expect(isScheduledOn(thrice, "2026-12-02")).toBe(true);
  });

  it("compte la série en cours, aujourd'hui pas encore coché compris", () => {
    const done = new Set(["2026-11-29", "2026-11-30", "2026-12-01", "2026-12-02"]);
    expect(habitStreak(daily, done, "2026-12-03")).toEqual({ value: 4, unit: "jours" });
    expect(habitStreak(daily, new Set([...done, "2026-12-03"]), "2026-12-03")).toEqual({ value: 5, unit: "jours" });
    expect(habitStreak(daily, new Set(["2026-12-01"]), "2026-12-03")).toEqual({ value: 0, unit: "jours" });
    // Lundi et jeudi : les jours non prévus ne cassent pas la série.
    const gym = new Set(["2026-11-23", "2026-11-26", "2026-11-30", "2026-12-03"]);
    expect(habitStreak(gymDays, gym, "2026-12-03")).toEqual({ value: 4, unit: "jours" });
    // Accordée : « série de 1 jour », pas « 1 jours ».
    expect(describeStreak({ value: 1, unit: "jours" })).toBe("1 jour");
    expect(describeStreak({ value: 4, unit: "jours" })).toBe("4 jours");
    expect(describeStreak({ value: 1, unit: "semaines" })).toBe("1 semaine");
    expect(describeStreak({ value: 2, unit: "semaines" })).toBe("2 semaines");
  });

  it("compte les semaines réussies d'une habitude « N fois par semaine »", () => {
    const done = new Set(["2026-11-17", "2026-11-18", "2026-11-20", "2026-11-23", "2026-11-25", "2026-11-27", "2026-12-01"]);
    expect(weekCount(done, "2026-11-25")).toBe(3);
    // Cette semaine (1 sur 3) ne compte pas encore ; les deux précédentes, oui.
    expect(habitStreak(thrice, done, "2026-12-03")).toEqual({ value: 2, unit: "semaines" });
    expect(completionRate(thrice, done, "2026-12-03", 21)).toBeCloseTo(2 / 3);
    expect(completionRate(daily, new Set(["2026-12-03", "2026-12-02"]), "2026-12-03", 4)).toBe(0.5);
    expect(completionRate(gymDays, new Set(), "2026-12-02", 2)).toBeNull();
  });

  it("coche seule selon une règle, et la décrit", () => {
    const facts = { workouts: [{ sport: "running" as const, minutes: 32 }], sleepHours: 6.8, steps: 9500, mindfulMinutes: null };
    const run = { kind: "workout" as const, sport: "running" as const, minMinutes: 30 };
    expect(autoRuleSchema.parse(run)).toEqual(run);
    expect(autoRuleMet(run, facts)).toBe(true);
    expect(autoRuleMet({ ...run, minMinutes: 45 }, facts)).toBe(false);
    expect(autoRuleMet(autoRuleSchema.parse({ kind: "workout" }), facts)).toBe(true);
    expect(autoRuleMet({ kind: "sleep", minHours: 7 }, facts)).toBe(false);
    expect(autoRuleMet({ kind: "steps", min: 8000 }, facts)).toBe(true);
    expect(autoRuleMet({ kind: "mindful", minMinutes: 5 }, facts)).toBe(false);
    expect(describeAutoRule(run)).toBe("cochée seule après une séance de course à pied d'au moins 30 min");
    expect(describeAutoRule({ kind: "sleep", minHours: 7.5 })).toBe("cochée seule après une nuit d'au moins 7,5 h");
    expect(describeAutoRule({ kind: "steps", min: 10000 })?.replace(/\s/g, " ")).toBe("cochée seule à partir de 10 000 pas");
    expect(autoRuleSchema.safeParse({ kind: "météo" }).success).toBe(false);
  });
});

describe("journal", () => {
  it("nomme une entrée par sa date seulement, et l'humeur par un mot", () => {
    expect(entryTitle("2026-12-03")).toBe("Journal du 3 décembre 2026");
    expect(longDay("2026-12-03")).toBe("jeudi 3 décembre 2026");
    expect(moodLabel(4)).toBe("Bonne");
    expect(moodLabel(null)).toBeNull();
    expect(moodLabel(9)).toBeNull();
  });
});
