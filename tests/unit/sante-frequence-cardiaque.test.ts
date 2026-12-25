import { describe, expect, it } from "vitest";
import { formatHeartRate } from "@/domains/health/measures";
import { parseHealthExport } from "@/domains/sport/health-export";

/** ADR 0062 : la fréquence cardiaque d'une journée, telle que Health Auto Export l'envoie. Valeurs fictives. */
describe("fréquence cardiaque du jour", () => {
  const send = (units: string, data: unknown[]) => parseHealthExport({ data: { metrics: [{ name: "heart_rate", units, data }] } });
  const heart = (parsed: ReturnType<typeof parseHealthExport>) =>
    Object.fromEntries(parsed.metrics.filter((m) => m.kind === "heart_rate").map((m) => [m.day, m.value]));

  it("garde le plus bas, la moyenne et le plus haut d'une journée agrégée", () => {
    const parsed = send("count/min", [{ date: "2026-12-03 00:00:00 +0100", Min: 48, Avg: 66.6, Max: 142 }]);
    expect(heart(parsed)).toEqual({ "2026-12-03": { min: 48, avg: 67, max: 142, samples: 1 } });
    expect(parsed.ignored).toBe(0);
  });

  it("regroupe des points par heure : plus bas des plus bas, plus haut des plus hauts, moyenne des moyennes", () => {
    const parsed = send("bpm", [
      { date: "2026-12-03 08:00:00 +0100", Min: 52, Avg: 60, Max: 75 },
      { date: "2026-12-03 18:00:00 +0100", Min: 70, Avg: 120, Max: 168 },
      { date: "2026-12-03 23:00:00 +0100", Min: 46, Avg: 51, Max: 58 },
      { date: "2026-12-04 08:00:00 +0100", Min: 50, Avg: 58, Max: 70 },
    ]);
    expect(heart(parsed)).toEqual({
      "2026-12-03": { min: 46, avg: 77, max: 168, samples: 3 },
      "2026-12-04": { min: 50, avg: 58, max: 70, samples: 1 },
    });
  });

  it("accepte des échantillons simples (qty)", () => {
    const parsed = send("count/min", [
      { date: "2026-12-03 08:00:00 +0100", qty: 60 },
      { date: "2026-12-03 08:05:00 +0100", qty: 90 },
    ]);
    expect(heart(parsed)).toEqual({ "2026-12-03": { min: 60, avg: 75, max: 90, samples: 2 } });
  });

  it("écarte ce qui est hors bornes, dans le désordre, sans date ou dans une unité inconnue, et le compte", () => {
    const parsed = send("count/min", [
      { date: "2026-12-03 08:00:00 +0100", Min: 5, Avg: 60, Max: 75 },
      { date: "2026-12-03 09:00:00 +0100", Min: 80, Avg: 60, Max: 75 },
      { date: "2026-12-03 10:00:00 +0100", Min: 50, Avg: 60, Max: 400 },
      { Min: 50, Avg: 60, Max: 75 },
      { date: "2026-12-03 11:00:00 +0100" },
    ]);
    expect(heart(parsed)).toEqual({});
    expect(parsed.ignored).toBe(5);
    // Une unité inconnue n'est pas devinée.
    const other = send("count/s", [{ date: "2026-12-03 08:00:00 +0100", Min: 1, Avg: 1.1, Max: 2 }]);
    expect(heart(other)).toEqual({});
    expect(other.ignoredDetails).toEqual([{ name: "heart_rate", reason: "unknown_unit", unit: "count/s", count: 1 }]);
  });

  it("s'écrit « plus bas – plus haut (moyenne) »", () => {
    expect(formatHeartRate({ min: 48, avg: 67, max: 142, samples: 24 })).toBe("48 – 142 bpm (moyenne 67)");
  });
});
