import { describe, expect, it } from "vitest";
import { isoWeek } from "@/lib/time";

describe("isoWeek", () => {
  it("donne la semaine ISO d'une date locale", () => {
    expect(isoWeek("2026-12-20")).toBe(51);
    expect(isoWeek("2026-12-23")).toBe(52);
    expect(isoWeek("2026-01-05")).toBe(2);
  });
  it("rattache les jours de bord d'année à la bonne semaine", () => {
    // Le 1er janvier 2027 est un vendredi : il appartient encore à la semaine 53 de 2026.
    expect(isoWeek("2027-01-01")).toBe(53);
    expect(isoWeek("2027-01-04")).toBe(1);
    // Le 31 décembre 2024 est un mardi : déjà la semaine 1 de 2025.
    expect(isoWeek("2024-12-31")).toBe(1);
  });
});
