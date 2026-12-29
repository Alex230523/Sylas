import { describe, expect, it } from "vitest";
import { calisthenicsAdvice, skillProgress } from "@/domains/sport/calisthenics";
import { sectionOf } from "@/domains/sport/overview";
import { sectionOfPlanned } from "@/domains/sport/planning";
import type { Skill } from "@/domains/sport/plan";
import { agendaTitle } from "@/domains/sport/running";

const today = "2026-12-29";
const skill = (name: string, steps: string[], currentStep: number, reached: Record<number, string> = {}): Skill => ({
  id: name,
  name,
  steps,
  currentStep,
  notes: null,
  reached,
});

describe("calisthénie : une section à part", () => {
  it("une séance de calisthénie n'est ni de la salle ni une course, même faite à la salle", () => {
    expect(sectionOf({ sport: "calisthenics", gym: false })).toBe("calisthenie");
    expect(sectionOf({ sport: "calisthenics", gym: true })).toBe("calisthenie");
    expect(sectionOf({ sport: "strength", gym: false })).toBe("salle");
    expect(sectionOf({ sport: "running", gym: false })).toBe("course");
  });

  it("une séance prévue de calisthénie garde sa section, et un titre d'agenda neutre", () => {
    expect(sectionOfPlanned({ sport: "calisthenics", routineId: null, runTemplateId: null })).toBe("calisthenie");
    expect(agendaTitle("calisthenie", null)).toBe("Calisthénie");
  });
});

describe("skillProgress", () => {
  it("compte les étapes maîtrisées et donne la suivante", () => {
    const p = skillProgress(
      skill("Front lever", ["Scapular pulls", "Tuck", "Advanced tuck", "Full"], 1, { 0: "2026-10-01", 1: "2026-12-01" }),
      today,
    );
    expect(p).toMatchObject({
      done: 2,
      total: 4,
      complete: false,
      current: "Tuck",
      next: "Advanced tuck",
      lastOn: "2026-12-01",
      daysSince: 28,
    });
  });

  it("rien de maîtrisé : pas d'étape courante, la première à travailler", () => {
    expect(skillProgress(skill("Handstand", ["Mur", "Libre"], -1), today)).toMatchObject({
      done: 0,
      current: null,
      next: "Mur",
      lastOn: null,
      daysSince: null,
    });
  });

  it("tout franchi : terminée, plus d'étape suivante", () => {
    expect(skillProgress(skill("L-sit", ["Tuck", "Complet"], 1, { 0: "2026-01-01", 1: "2026-06-01" }), today)).toMatchObject({
      complete: true,
      next: null,
    });
  });

  it("ignore la date d'une étape au-delà de l'étape maîtrisée (étape reculée)", () => {
    expect(skillProgress(skill("Pistol", ["Box", "Assisté", "Complet"], 0, { 0: "2026-03-01", 1: "2026-09-01" }), today).lastOn).toBe(
      "2026-03-01",
    );
  });
});

describe("calisthenicsAdvice", () => {
  const skills = [
    skill("Handstand", ["Mur", "Kick-up", "Libre"], 1, { 0: "2026-09-01", 1: "2026-12-20" }),
    skill("Muscle-up", ["Tractions", "Négatives", "Strict"], 0, { 0: "2026-08-01" }),
    skill("L-sit", ["Tuck", "Complet"], 1, { 0: "2026-01-01", 1: "2026-06-01" }),
  ];

  it("met l'accent sur la figure non terminée qui n'a plus avancé depuis le plus longtemps", () => {
    const advice = calisthenicsAdvice(skills, ["2026-12-22", "2026-12-15"], today);
    expect(advice.focus?.name).toBe("Muscle-up");
    expect(advice.work.map((w) => [w.name, w.step, w.focus])).toEqual([
      ["Muscle-up", "Négatives", true],
      ["Handstand", "Libre", false],
    ]);
    expect(advice.sessions28).toBe(2);
    expect(advice.reasons[0]).toBe(
      "Accent sur Muscle-up : c'est la figure qui n'a plus avancé depuis le plus longtemps (dernière étape il y a 150 jours).",
    );
  });

  it("une figure jamais avancée passe avant toutes", () => {
    const advice = calisthenicsAdvice([...skills, skill("Pistol", ["Box", "Complet"], -1)], ["2026-12-22"], today);
    expect(advice.focus?.name).toBe("Pistol");
    expect(advice.reasons[0]).toContain("aucune étape franchie");
  });

  it("après plus de 14 jours sans séance, fait reprendre par l'étape maîtrisée", () => {
    const advice = calisthenicsAdvice(skills, ["2026-12-01"], today);
    expect(advice.lastSessionDays).toBe(28);
    expect(advice.work[0]!.step).toBe("Tractions, puis Négatives");
    expect(advice.reasons.join(" ")).toContain("reprends par l'étape maîtrisée");
  });

  it("sans séance enregistrée ni figure, le dit sans rien inventer", () => {
    expect(calisthenicsAdvice([], [], today)).toMatchObject({ focus: null, work: [], sessions28: 0, lastSessionDays: null });
    expect(calisthenicsAdvice(skills, [], today).reasons.join(" ")).toContain("Aucune séance de calisthénie enregistrée");
  });

  it("une seule figure en cours : le dit simplement", () => {
    expect(calisthenicsAdvice([skills[1]!, skills[2]!], ["2026-12-22"], today).reasons[0]).toBe(
      "Accent sur Muscle-up : c'est ta seule figure en cours.",
    );
  });

  it("toutes les figures terminées : propose d'en ajouter", () => {
    const advice = calisthenicsAdvice([skills[2]!], ["2026-12-22"], today);
    expect(advice.focus).toBeNull();
    expect(advice.reasons[0]).toContain("au bout de leurs étapes");
  });

  it("ignore une séance datée dans le futur", () => {
    expect(calisthenicsAdvice(skills, ["2027-01-05"], today).lastSessionDays).toBeNull();
  });
});
