import { describe, expect, it } from "vitest";
import { AFTER_MIDNIGHT_MS, waitBeforeMidnight } from "../support/midnight";

/** Le lanceur des tests de bout en bout attend que minuit (Bruxelles) soit passé quand il tomberait pendant le passage. */
describe("attente avant minuit", () => {
  const minutes = (ms: number) => Math.round(ms / 60_000);

  it("en journée : aucune attente", () => {
    expect(waitBeforeMidnight(new Date("2026-12-31T09:00:00Z"))).toBe(0);
    // 23 h 04 à Bruxelles (hiver, UTC+1) : minuit est dans 56 minutes, le passage finit avant.
    expect(waitBeforeMidnight(new Date("2026-12-31T22:04:00Z"))).toBe(0);
    // Juste après minuit : la journée entière est devant.
    expect(waitBeforeMidnight(new Date("2026-12-31T23:01:00Z"))).toBe(0);
  });

  it("dans l'heure avant minuit : jusqu'à minuit passé de deux minutes", () => {
    // 23 h 30 à Bruxelles : 30 minutes jusqu'à minuit, plus la marge.
    expect(waitBeforeMidnight(new Date("2026-12-31T22:30:00Z"))).toBe(30 * 60_000 + AFTER_MIDNIGHT_MS);
    expect(minutes(waitBeforeMidnight(new Date("2026-12-31T22:59:00Z")))).toBe(3);
  });

  it("suit l'heure d'été : minuit à Bruxelles, pas minuit UTC", () => {
    // 23 h 30 à Bruxelles en juillet (UTC+2) : 21 h 30 UTC.
    expect(waitBeforeMidnight(new Date("2026-07-15T21:30:00Z"))).toBe(30 * 60_000 + AFTER_MIDNIGHT_MS);
    // 23 h 30 UTC en juillet : il est 1 h 30 à Bruxelles, rien à attendre.
    expect(waitBeforeMidnight(new Date("2026-07-15T23:30:00Z"))).toBe(0);
  });

  it("une suite courte n'attend que si minuit est tout proche", () => {
    expect(waitBeforeMidnight(new Date("2026-12-31T22:30:00Z"), 10)).toBe(0);
    expect(minutes(waitBeforeMidnight(new Date("2026-12-31T22:55:00Z"), 10))).toBe(7);
  });
});
