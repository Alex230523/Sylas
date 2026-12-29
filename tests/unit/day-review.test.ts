import { describe, expect, it } from "vitest";
import { dayReviewDue, pendingReview } from "@/domains/tasks/day-review";

/** Point de fin de journée (29/12/2026) : quand il s'affiche, et ce qui reste à confirmer. */
describe("point de fin de journée", () => {
  const task = (id: string, done: boolean) => ({ id, title: id, contextLabel: null, contextColor: null, done });

  it("ne garde que les tâches pas encore faites", () => {
    expect(pendingReview([task("a", false), task("b", true), task("c", false)]).map((t) => t.id)).toEqual(["a", "c"]);
  });

  it("s'affiche à partir de son heure, règle allumée, s'il reste quelque chose", () => {
    const due = { enabled: true, at: "18:30", nowTime: "18:30", pending: 2 };
    expect(dayReviewDue(due)).toBe(true);
    expect(dayReviewDue({ ...due, nowTime: "18:29" })).toBe(false);
    expect(dayReviewDue({ ...due, nowTime: "09:05" })).toBe(false);
    expect(dayReviewDue({ ...due, enabled: false })).toBe(false);
    expect(dayReviewDue({ ...due, pending: 0 })).toBe(false);
    // Un horaire qui n'est pas quotidien (réglé « toutes les N minutes ») : pas de point.
    expect(dayReviewDue({ ...due, at: null })).toBe(false);
  });
});
