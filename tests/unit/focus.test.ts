import { describe, expect, it } from "vitest";
import { formatClock, remainingAt } from "@/lib/focus";

/** Le minuteur de la concentration (plan unique 24) : le temps se lit depuis une échéance absolue. */
describe("minuteur de concentration", () => {
  const start = Date.parse("2026-12-19T14:35:00Z");
  const running = { endsAt: "2026-12-19T15:05:00Z", remainingSeconds: 0, plannedSeconds: 1800 };

  it("compte depuis l'échéance, même après un onglet caché ou une veille", () => {
    expect(remainingAt(running, start)).toBe(1800);
    // 10 minutes sans aucun battement (veille) : le temps restant est juste dès le réveil.
    expect(remainingAt(running, start + 600_000)).toBe(1200);
    expect(remainingAt(running, start + 600_000 + 400)).toBe(1200);
  });

  it("s'arrête à zéro sans devenir négatif", () => {
    expect(remainingAt(running, start + 1800_000)).toBe(0);
    expect(remainingAt(running, start + 7200_000)).toBe(0);
  });

  it("en pause, garde les secondes figées quelle que soit l'heure", () => {
    const paused = { endsAt: null, remainingSeconds: 754, plannedSeconds: 1800 };
    expect(remainingAt(paused, start)).toBe(754);
    expect(remainingAt(paused, start + 3600_000)).toBe(754);
  });

  it("affiche minutes et secondes", () => {
    expect(formatClock(1452)).toBe("24:12");
    expect(formatClock(0)).toBe("00:00");
    expect(formatClock(6300)).toBe("105:00");
  });
});
