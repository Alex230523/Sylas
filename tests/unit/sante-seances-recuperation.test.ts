import { describe, expect, it } from "vitest";
import { afterSessionSplit, MIN_DAYS_PER_GROUP } from "@/domains/health/session-recovery";

/** ADR 0064 : les lendemains de séance face aux autres jours. Jours et valeurs fictifs. */
describe("séances et récupération", () => {
  const day = (d: number) => `2026-11-${String(d).padStart(2, "0")}`;
  // Séances les 2, 4, 6, 8 et 10 : les lendemains sont les 3, 5, 7, 9 et 11.
  const sessions = new Set([2, 4, 6, 8, 10].map(day));
  const points = Array.from({ length: 12 }, (_, i) => ({ day: day(i + 1), value: sessions.has(day(i)) ? 50 : 60 }));

  it("sépare les jours dont la veille portait une séance, et donne les deux moyennes", () => {
    expect(afterSessionSplit(points, sessions, day(1), day(12))).toEqual({
      afterSession: { days: 5, mean: 50 },
      otherDays: { days: 7, mean: 60 },
    });
  });

  it("ne compte que les jours de la période, bornes comprises", () => {
    // Du 3 au 12 : 5 lendemains de séance, 5 autres jours (4, 6, 8, 10, 12).
    expect(afterSessionSplit(points, sessions, day(3), day(12))).toMatchObject({ afterSession: { days: 5 }, otherDays: { days: 5 } });
    // Du 4 au 12 : il ne reste que 4 lendemains de séance.
    expect(afterSessionSplit(points, sessions, day(4), day(12))).toBeNull();
  });

  it("ne dit rien sous 5 jours de chaque côté, ni sans séance, ni sans mesure", () => {
    expect(MIN_DAYS_PER_GROUP).toBe(5);
    expect(afterSessionSplit(points, new Set(), day(1), day(12))).toBeNull();
    expect(afterSessionSplit([], sessions, day(1), day(12))).toBeNull();
    // Une séance tous les jours : aucun « autre jour ».
    const everyDay = new Set(Array.from({ length: 12 }, (_, i) => day(i + 1)));
    expect(afterSessionSplit(points, everyDay, day(2), day(12))).toBeNull();
  });

  it("une séance le dernier jour du mois compte pour le premier du mois suivant", () => {
    const end = new Set(["2026-11-26", "2026-11-27", "2026-11-28", "2026-11-29", "2026-11-30"]);
    const values = [
      ...["2026-11-27", "2026-11-28", "2026-11-29", "2026-11-30", "2026-12-01"].map((d) => ({ day: d, value: 7 })),
      ...["2026-12-02", "2026-12-03", "2026-12-04", "2026-12-05", "2026-12-06"].map((d) => ({ day: d, value: 8 })),
    ];
    expect(afterSessionSplit(values, end, "2026-11-27", "2026-12-06")).toEqual({
      afterSession: { days: 5, mean: 7 },
      otherDays: { days: 5, mean: 8 },
    });
  });
});
