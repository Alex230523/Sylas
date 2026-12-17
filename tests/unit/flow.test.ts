import { describe, expect, it } from "vitest";
import { chooseFlowTasks, flowOccurrences, type FlowBlock } from "@/domains/calendar/flow";

/** Périodes de flow : occurrences d'une semaine et choix des tâches proposées. */
const block = (weekdays: number[], start = "09:00", end = "11:30"): FlowBlock => ({
  id: "00000000-0000-4000-8000-000000000001",
  label: "Écriture",
  weekdays,
  startTime: start,
  endTime: end,
  contextId: null,
  contextLabel: null,
  contextColor: null,
  autoFill: true,
});

describe("périodes de flow", () => {
  it("pose une période les jours voulus (1 = lundi), en minutes depuis minuit", () => {
    // Semaine du lundi 14 décembre 2026.
    const days = ["2026-12-14", "2026-12-15", "2026-12-16", "2026-12-17", "2026-12-18", "2026-12-19", "2026-12-20"];
    const occurrences = flowOccurrences([block([2, 4, 7])], days);
    expect(occurrences.map((o) => o.date)).toEqual(["2026-12-15", "2026-12-17", "2026-12-20"]);
    expect(occurrences[0]).toMatchObject({ startMinutes: 540, endMinutes: 690, startTime: "09:00" });
  });

  it("propose les tâches les plus urgentes qui tiennent, avec une marge, sans reprendre une tâche déjà prise", () => {
    const tasks = [
      { id: "a", title: "Longue", estimateMinutes: 120, urgency: 90 },
      { id: "b", title: "Moyenne", estimateMinutes: 45, urgency: 80 },
      { id: "c", title: "Sans durée", estimateMinutes: null, urgency: 70 },
      { id: "d", title: "Courte", estimateMinutes: 15, urgency: 10 },
      { id: "e", title: "Déjà prise", estimateMinutes: 15, urgency: 99 },
    ];
    // 150 min, marge de 15 % : 127 min utilisables. La plus urgente (120 min) y entre, puis plus rien ne tient.
    expect(chooseFlowTasks(150, tasks, new Set(["e"]))).toEqual({ taskIds: ["a"], titles: ["Longue"], minutes: 120 });
    // 90 min : 76 utilisables → moyenne (45) + sans durée (30, par défaut).
    expect(chooseFlowTasks(90, tasks, new Set(["e"])).taskIds).toEqual(["b", "c"]);
    expect(chooseFlowTasks(10, tasks, new Set()).taskIds).toEqual([]);
  });
});
