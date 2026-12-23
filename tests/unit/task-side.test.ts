import { describe, expect, it } from "vitest";
import { taskSide } from "@/lib/task-side";

const task = (title: string, extra: Partial<Parameters<typeof taskSide>[0][number]> = {}) => ({
  id: title,
  title,
  contextLabel: null,
  contextColor: null,
  dueOn: null,
  waitingFor: null,
  recurrence: null,
  ...extra,
});

describe("taskSide", () => {
  const today = "2026-12-23";

  it("compte les tâches par casquette, la plus chargée d'abord, et nomme celles qui n'en ont pas", () => {
    const side = taskSide(
      [
        task("a", { contextLabel: "Perso" }),
        task("b", { contextLabel: "Club", contextColor: "#f97316" }),
        task("c", { contextLabel: "Perso" }),
        task("d"),
      ],
      [],
      today,
    );
    expect(side.byContext).toEqual([
      { label: "Perso", color: null, count: 2 },
      { label: "Club", color: "#f97316", count: 1 },
      { label: "Sans casquette", color: null, count: 1 },
    ]);
  });

  it("ne garde que les tâches répétées des sept prochains jours, dans l'ordre", () => {
    const side = taskSide(
      [
        task("plus tard", { recurrence: "FREQ=WEEKLY", dueOn: "2026-12-30" }),
        task("samedi", { recurrence: "FREQ=WEEKLY", dueOn: "2026-12-26" }),
        task("hier", { recurrence: "FREQ=WEEKLY", dueOn: "2026-12-22" }),
        task("demain", { recurrence: "FREQ=DAILY", dueOn: "2026-12-24" }),
        task("sans répétition", { dueOn: "2026-12-24" }),
      ],
      [],
      today,
    );
    expect(side.recurring.map((t) => t.title)).toEqual(["demain", "samedi"]);
  });

  it("montre quatre attentes au plus, et dit combien il y en a", () => {
    const waiting = ["a", "b", "c", "d", "e"].map((t) => task(t, { waitingFor: "Garage (démo)" }));
    const side = taskSide([], waiting, today);
    expect(side.waiting).toHaveLength(4);
    expect(side.waitingTotal).toBe(5);
  });
});
