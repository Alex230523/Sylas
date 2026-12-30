import { describe, expect, it } from "vitest";
import { adviseLoad, explainAdvice, formatAdvice, type PastSession } from "@/domains/sport/progression";

/** Conseil de charge (30/12/2026) : la règle validée par Alex, cas par cas. Charges fictives. */
const target = { sets: 4, amount: 10, load: 40, loadUnit: "kg" as const };
const session = (day: string, load: number | null, reps: number[]): PastSession => ({
  day,
  sets: reps.map((amount) => ({ amount, load, loadUnit: "kg" as const })),
});
const full = [10, 10, 10, 10];

describe("conseil de charge", () => {
  it("premier passage : la charge de base du modèle", () => {
    const advice = adviseLoad({ target, history: [] });
    expect(advice).toMatchObject({ sets: 4, amount: 10, load: 40, reason: "first" });
    expect(formatAdvice(advice)).toBe("4 × 10 à 40 kg");
  });

  it("tout réussi une fois : encore une fois ; deux fois de suite à la même charge : un cran de plus", () => {
    expect(adviseLoad({ target, history: [session("2027-03-01", 40, full)] })).toMatchObject({ load: 40, reason: "confirm" });
    const up = adviseLoad({ target, history: [session("2027-03-01", 40, full), session("2027-03-05", 40, full)] });
    expect(up).toMatchObject({ load: 42.5, reason: "up" });
    expect(formatAdvice(up)).toBe("4 × 10 à 42,5 kg");
    expect(explainAdvice(up)).toMatch(/deux séances de suite : un cran de plus/);
    // Réussi à 37,5 puis à 40 : ce n'est qu'une fois à 40.
    expect(adviseLoad({ target, history: [session("2027-03-01", 37.5, full), session("2027-03-05", 40, full)] }).reason).toBe("confirm");
  });

  it("le palier de l'exercice remplace 2,5 kg ; en livres, 5 lb à défaut", () => {
    const twice = [session("2027-03-01", 40, full), session("2027-03-05", 40, full)];
    expect(adviseLoad({ target, history: twice, step: 1 }).load).toBe(41);
    const lb = twice.map((s) => ({ ...s, sets: s.sets.map((x) => ({ ...x, load: 90, loadUnit: "lb" as const })) }));
    expect(adviseLoad({ target: { ...target, load: 90, loadUnit: "lb" }, history: lb })).toMatchObject({ load: 95, loadUnit: "lb" });
  });

  it("presque réussi : même charge ; deux séances ratées de suite : un cran de moins", () => {
    const almost = session("2027-03-05", 40, [10, 10, 10, 9]);
    expect(adviseLoad({ target, history: [session("2027-03-01", 40, full), almost] })).toMatchObject({ load: 40, reason: "retry" });
    expect(adviseLoad({ target, history: [session("2027-03-01", 40, [10, 9, 8, 8]), almost] })).toMatchObject({
      load: 37.5,
      reason: "down",
    });
    // Une série en moins que prévu n'est pas une réussite.
    expect(adviseLoad({ target, history: [session("2027-03-05", 40, [10, 10, 10])] }).reason).toBe("retry");
  });

  it("forme moyenne : pas de hausse ; forme basse : pas de hausse et une série de moins ; bonne ou inconnue : tel quel", () => {
    const twice = [session("2027-03-01", 40, full), session("2027-03-05", 40, full)];
    const fair = adviseLoad({ target, history: twice, readiness: "fair" });
    expect(fair).toMatchObject({ load: 40, sets: 4, raiseHeld: true, held: "none" });
    expect(explainAdvice(fair)).toBe("Tout réussi deux séances de suite. Forme du jour moyenne : pas de hausse aujourd'hui.");
    const low = adviseLoad({ target, history: twice, readiness: "low" });
    expect(low).toMatchObject({ load: 40, sets: 3, raiseHeld: true, held: "one_set_less" });
    expect(explainAdvice(low)).toMatch(/Forme du jour basse : pas de hausse, et une série de moins\./);
    expect(adviseLoad({ target, history: [session("2027-03-05", 40, full)], readiness: "low" })).toMatchObject({
      sets: 3,
      raiseHeld: false,
    });
    for (const readiness of ["good", "unknown", null] as const) expect(adviseLoad({ target, history: twice, readiness }).load).toBe(42.5);
    expect(adviseLoad({ target: { ...target, sets: 1 }, history: [], readiness: "low" }).sets).toBe(1);
  });

  it("au poids du corps, sans charge : on vise les répétitions", () => {
    const body = { sets: 4, amount: 10, load: null, loadUnit: "kg" as const };
    expect(adviseLoad({ target: body, history: [] })).toMatchObject({ load: null, reason: "no_load" });
    const advice = adviseLoad({ target: body, history: [session("2027-03-05", null, [10, 10, 9, 8])] });
    expect(advice).toMatchObject({ load: null, reason: "no_load" });
    expect(formatAdvice(advice)).toBe("4 × 10");
  });
});
