import { describe, expect, it } from "vitest";
import {
  formatLoad,
  formatPrescription,
  formatRest,
  parseDecimal,
  prescriptionText,
  supersetPartner,
  type PrescribedExercise,
} from "@/domains/sport/exercises";
import { exerciseInputSchema, prescriptionInputSchema } from "@/domains/sport/plan";

/** Plan unique 40 : bibliothèque d'exercices et séances types (fonctions pures). Données fictives. */
const line = (patch: Partial<PrescribedExercise> = {}): PrescribedExercise => ({
  exerciseId: "00000000-0000-4000-8000-000000000001",
  name: "Développé couché",
  variant: null,
  equipment: "barbell",
  primaryMuscles: ["chest"],
  secondaryMuscles: ["triceps"],
  sets: 4,
  targetUnit: "reps",
  targetMin: 8,
  targetMax: 10,
  load: 62.5,
  loadUnit: "kg",
  restSeconds: 120,
  instructions: null,
  ...patch,
});

describe("plan unique 40 : une ligne de séance type", () => {
  it("séries, cible, charge et repos", () => {
    expect(formatPrescription(line())).toBe("4 × 8–10 · 62,5 kg · repos 2 min");
    expect(formatPrescription(line({ targetMax: 8 }))).toBe("4 × 8 · 62,5 kg · repos 2 min");
    expect(formatPrescription(line({ targetMin: null, targetMax: null, load: null, restSeconds: null }))).toBe("4 séries");
  });

  it("unités : livres, secondes, mètres ; une charge absente n'est pas zéro", () => {
    expect(formatPrescription(line({ load: 135, loadUnit: "lb" }))).toBe("4 × 8–10 · 135 lb · repos 2 min");
    expect(
      formatPrescription(
        line({ equipment: "bodyweight", targetUnit: "seconds", targetMin: 30, targetMax: 45, load: null, restSeconds: 45 }),
      ),
    ).toBe("4 × 30–45 s · poids du corps · repos 45 s");
    expect(
      formatPrescription(line({ equipment: "dumbbell", targetUnit: "meters", targetMin: 20, targetMax: null, load: 24, restSeconds: 90 })),
    ).toBe("4 × 20 m · 24 kg · repos 1 min 30");
    expect(formatLoad({ equipment: "barbell", load: null, loadUnit: "kg" })).toBeNull();
  });

  it("poids du corps : la charge est un lest ajouté", () => {
    expect(formatLoad({ equipment: "bodyweight", load: null, loadUnit: "kg" })).toBe("poids du corps");
    expect(formatLoad({ equipment: "bodyweight", load: 10, loadUnit: "kg" })).toBe("poids du corps + 10 kg");
    expect(formatRest(0)).toBe("0 s");
    expect(formatRest(150)).toBe("2 min 30");
  });

  it("le texte d'une séance type nomme la variante", () => {
    expect(
      prescriptionText([
        line({ variant: "prise serrée" }),
        line({ name: "Dips", equipment: "bodyweight", load: 5, sets: 3, targetMin: 10, targetMax: null }),
      ]),
    ).toBe("Développé couché (prise serrée) — 4 × 8–10 · 62,5 kg · repos 2 min\nDips — 3 × 10 · poids du corps + 5 kg · repos 2 min");
  });

  it("superset : la ligne marquée s'enchaîne avec la précédente, jamais la première", () => {
    const lines = [line({ supersetWithPrevious: true }), line({ name: "Curl", supersetWithPrevious: true }), line({ name: "Dips" })];
    expect(supersetPartner(lines, 0)).toBeNull();
    expect(supersetPartner(lines, 1)).toBe(lines[0]);
    expect(supersetPartner(lines, 2)).toBeNull();
    expect(supersetPartner(lines, 9)).toBeNull();
    expect(
      prescriptionText(lines)
        .split("\n")
        .map((l) => l.startsWith("↔ ")),
    ).toEqual([false, true, false]);
  });

  it("une charge saisie à la virgule ou au point", () => {
    expect(parseDecimal("62,5")).toBe(62.5);
    expect(parseDecimal(" 62.5 ")).toBe(62.5);
    expect(parseDecimal("")).toBeNull();
    expect(parseDecimal("abc")).toBeNull();
  });
});

describe("plan unique 40 : règles de saisie", () => {
  it("un exercice a au moins un muscle principal, et un muscle n'est pas principal et secondaire à la fois", () => {
    expect(exerciseInputSchema.safeParse({ name: "Tractions", primaryMuscles: [] }).success).toBe(false);
    expect(exerciseInputSchema.safeParse({ name: "Tractions", primaryMuscles: ["back"], secondaryMuscles: ["back"] }).success).toBe(false);
    const ok = exerciseInputSchema.parse({ name: "Tractions", primaryMuscles: ["back"], secondaryMuscles: ["biceps"], variant: "" });
    expect(ok).toMatchObject({ equipment: "bodyweight", variant: null, instructions: null });
    expect(exerciseInputSchema.safeParse({ name: "X", primaryMuscles: ["inconnu"] }).success).toBe(false);
  });

  it("une ligne : cible haute au-dessus de la basse, unités connues, séries bornées", () => {
    const base = { exerciseId: "00000000-0000-4000-8000-000000000001", sets: 3 };
    expect(prescriptionInputSchema.parse(base)).toMatchObject({ targetUnit: "reps", loadUnit: "kg" });
    expect(prescriptionInputSchema.safeParse({ ...base, targetMin: 12, targetMax: 8 }).success).toBe(false);
    expect(prescriptionInputSchema.safeParse({ ...base, loadUnit: "stone" }).success).toBe(false);
    expect(prescriptionInputSchema.safeParse({ ...base, sets: 0 }).success).toBe(false);
    expect(prescriptionInputSchema.safeParse({ ...base, load: -5 }).success).toBe(false);
  });
});
