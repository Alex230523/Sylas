import { describe, expect, it } from "vitest";
import { MIN_NIGHTS_PER_HALF, nightHalves, type NightEnvironment } from "@/domains/health/sleep-environment";

/** ADR 0063 : les nuits d'un capteur coupées en deux moitiés égales. Nuits fictives. */
describe("deux moitiés de nuits", () => {
  const id = "sensor.chambre_temperature";
  const night = (index: number, mean: number | null, asleepHours: number): NightEnvironment => ({
    day: `2026-11-${String(index + 1).padStart(2, "0")}`,
    asleepHours,
    sensors: mean === null ? {} : { [id]: { mean, min: mean - 0.5, max: mean + 0.5, readings: 80, expected: 84 } },
  });

  it("coupe 14 nuits en 7 et 7 d'après le capteur, et donne le sommeil moyen de chaque moitié", () => {
    // Données dans le désordre : 7 nuits de 17 à 17,6 °C (7 h de sommeil), 7 nuits de 20 à 20,6 °C (6 h).
    const nights = Array.from({ length: 14 }, (_, i) => (i % 2 === 0 ? night(i, 17 + i / 20, 7) : night(i, 20 + i / 20, 6)));
    const halves = nightHalves(nights, id)!;
    expect(halves.setAside).toBe(0);
    expect(halves.low).toMatchObject({ nights: 7, from: 17, asleepHours: 7 });
    expect(halves.high).toMatchObject({ nights: 7, asleepHours: 6 });
    expect(halves.low.to).toBeLessThan(halves.high.from);
  });

  it("met de côté la nuit du milieu quand le nombre est impair", () => {
    const nights = Array.from({ length: 15 }, (_, i) => night(i, 16 + i, 7));
    const halves = nightHalves(nights, id)!;
    expect(halves).toMatchObject({ setAside: 1, low: { nights: 7, from: 16, to: 22 }, high: { nights: 7, from: 24, to: 30 } });
  });

  it("ne dit rien sous 7 nuits par moitié, en ne comptant que les nuits de ce capteur", () => {
    expect(MIN_NIGHTS_PER_HALF).toBe(7);
    expect(
      nightHalves(
        Array.from({ length: 13 }, (_, i) => night(i, 16 + i, 7)),
        id,
      ),
    ).toBeNull();
    // 20 nuits, mais 12 seulement avec ce capteur.
    const partial = Array.from({ length: 20 }, (_, i) => night(i, i < 12 ? 16 + i : null, 7));
    expect(nightHalves(partial, id)).toBeNull();
    expect(nightHalves(partial, "sensor.autre")).toBeNull();
  });

  it("ne coupe pas quand les deux moitiés se touchent (même valeur de part et d'autre)", () => {
    expect(
      nightHalves(
        Array.from({ length: 14 }, (_, i) => night(i, 19, 7)),
        id,
      ),
    ).toBeNull();
    const tied = Array.from({ length: 14 }, (_, i) => night(i, i < 6 ? 17 : i < 9 ? 19 : 21, 7));
    expect(nightHalves(tied, id)).toBeNull();
  });
});
