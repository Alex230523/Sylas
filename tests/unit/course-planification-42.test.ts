import { describe, expect, it } from "vitest";
import { sectionOfPlanned } from "@/domains/sport/planning";
import {
  agendaTitle,
  formatBlock,
  formatBlocks,
  formatEffort,
  formatTotals,
  RUN_PRESETS,
  runBlocksSchema,
  runTotals,
  suggestedMinutes,
} from "@/domains/sport/running";

/** Plan unique 42 : modèles de sortie et planification (fonctions pures). */
describe("plan unique 42 : blocs d'une sortie", () => {
  it("une durée ou une distance, dite comme on la dit en courant", () => {
    expect(formatEffort({ unit: "seconds", value: 900 })).toBe("15 min");
    expect(formatEffort({ unit: "seconds", value: 90 })).toBe("1 min 30");
    expect(formatEffort({ unit: "seconds", value: 45 })).toBe("45 s");
    expect(formatEffort({ unit: "seconds", value: 5400 })).toBe("1 h 30");
    expect(formatEffort({ unit: "meters", value: 400 })).toBe("400 m");
    expect(formatEffort({ unit: "meters", value: 12_500 })).toBe("12,5 km");
  });

  it("les quatre modèles de départ", () => {
    expect(formatBlocks(RUN_PRESETS.easy)).toBe("40 min facile");
    expect(formatBlocks(RUN_PRESETS.intervals)).toBe(
      "Échauffement 15 min facile · 6 × 400 m rapide, récup 1 min 30 · Retour au calme 10 min facile",
    );
    expect(formatBlocks(RUN_PRESETS.tempo)).toBe("Échauffement 15 min facile · 20 min allure seuil · Retour au calme 10 min facile");
    expect(formatBlocks(RUN_PRESETS.long)).toBe("1 h 30 facile");
    expect(
      formatBlock({
        kind: "main",
        repeats: 5,
        effort: { unit: "seconds", value: 180 },
        intensity: "hard",
        recovery: { unit: "meters", value: 200 },
      }),
    ).toBe("5 × 3 min rapide, récup 200 m");
  });

  it("totaux par unité, jamais convertis l'un dans l'autre ; créneau estimé au quart d'heure", () => {
    // 15 + 10 min, 6 × 400 m, 5 récupérations de 90 s.
    expect(runTotals(RUN_PRESETS.intervals)).toEqual({ seconds: 25 * 60 + 5 * 90, meters: 2400 });
    expect(formatTotals(RUN_PRESETS.intervals)).toBe("32 min 30 + 2,4 km");
    expect(formatTotals(RUN_PRESETS.easy)).toBe("40 min");
    expect(suggestedMinutes(RUN_PRESETS.intervals)).toBe(60);
    expect(suggestedMinutes(RUN_PRESETS.easy)).toBe(45);
    expect(
      suggestedMinutes([{ kind: "main", repeats: 1, effort: { unit: "meters", value: 1000 }, intensity: "easy", recovery: null }]),
    ).toBe(15);
  });

  it("une récupération n'existe qu'entre deux répétitions ; au moins un bloc", () => {
    expect(runBlocksSchema.safeParse([]).success).toBe(false);
    expect(
      runBlocksSchema.safeParse([
        { kind: "main", repeats: 1, effort: { unit: "meters", value: 1000 }, recovery: { unit: "seconds", value: 60 } },
      ]).success,
    ).toBe(false);
    expect(runBlocksSchema.parse([{ kind: "main", effort: { unit: "seconds", value: 600 } }])).toEqual([
      { kind: "main", repeats: 1, effort: { unit: "seconds", value: 600 }, intensity: "easy", recovery: null },
    ]);
  });
});

describe("plan unique 42 : ce qui part vers Apple Calendar", () => {
  it("un titre générique, sans nom de séance type ni exercice", () => {
    expect(agendaTitle("course", "intervals")).toBe("Course — fractionné");
    expect(agendaTitle("course", null)).toBe("Course");
    expect(agendaTitle("salle", null)).toBe("Salle");
    expect(agendaTitle("trek", null)).toBe("Trek");
    expect(agendaTitle("autres", null)).toBe("Sport");
  });

  it("la section d'une séance prévue", () => {
    expect(sectionOfPlanned({ sport: "strength", routineId: null, runTemplateId: null })).toBe("salle");
    expect(sectionOfPlanned({ sport: "running", routineId: null, runTemplateId: null })).toBe("course");
    expect(sectionOfPlanned({ sport: "hiking", routineId: null, runTemplateId: null })).toBe("trek");
    expect(sectionOfPlanned({ sport: "cycling", routineId: null, runTemplateId: null })).toBe("autres");
  });
});
