import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runAction } from "@/actions/run";
import { listEvents } from "@/lib/events/events";
import { listLinks } from "@/lib/items/links";
import { createCareerGoal } from "@/domains/objectives/career";
import { createLearning } from "@/domains/objectives/learning";
import { addNextAction, listReviews, loadPilotage, saveReview } from "@/domains/objectives/pilotage";
import { createGoal } from "@/domains/sport/goals";
import { createTask, getTask, setTaskStatus } from "@/domains/tasks/tasks";
import { createTestDatabase, type TestDatabase } from "../support/database";

/**
 * Pilotage des objectifs (ADR 0078) contre une vraie base : groupes de rythme,
 * prochaine action (une tâche reliée), bilan du mois. Titres fictifs.
 */
let db: TestDatabase;
const today = "2027-07-02";

beforeAll(async () => {
  db = await createTestDatabase("objectifs_pilotage");
});

afterAll(async () => {
  await db?.drop();
});

describe("pilotage", () => {
  let sport: string;
  let career: string;
  let learning: string;

  it("rien : des groupes vides, aucun bilan", async () => {
    const view = await loadPilotage(db.pool, today);
    expect(Object.values(view.groups).flat()).toEqual([]);
    expect(view).toMatchObject({
      withoutNext: 0,
      reviews: [],
      currentMonth: "2027-07-01",
      currentDone: false,
      previousMonth: "2027-06-01",
    });
  });

  it("les objectifs en cours se rangent par rythme, tous modules confondus", async () => {
    sport = await createGoal(
      db.pool,
      {
        kind: "volume",
        title: "Courir 300 km",
        sport: "running",
        metric: "distance",
        target: 300,
        startsOn: "2027-01-01",
        endsOn: "2027-12-31",
      },
      "owner",
    );
    career = await createCareerGoal(db.pool, { title: "Promotion fictive" }, "owner", today);
    learning = await createLearning(
      db.pool,
      { title: "Langue fictive", stage: "active", targetHours: 10, targetOn: "2027-12-31" },
      "owner",
      today,
    );
    const view = await loadPilotage(db.pool, today);
    expect(view.groups.watch.map((c) => c.id)).toEqual([sport]);
    expect(view.groups.unmeasured.map((c) => c.id)).toEqual([career]);
    // Commencé aujourd'hui, rien d'attendu encore : dans les temps.
    expect(view.groups.on_track.map((c) => c.id)).toEqual([learning]);
    expect(view.withoutNext).toBe(3);
  });

  it("prochaine action : une tâche « Prépare » l'objectif ; la première ouverte par échéance ; terminée, la suivante prend sa place", async () => {
    const later = await addNextAction(db.pool, { objectiveId: sport, title: "Sortie longue", dueOn: "2027-07-20" }, "owner");
    const sooner = await addNextAction(db.pool, { objectiveId: sport, title: "Acheter des chaussures", dueOn: "2027-07-05" }, "owner");
    expect((await listLinks(db.pool, sport)).map((l) => l.item.id).sort()).toEqual([later, sooner].sort());
    let view = await loadPilotage(db.pool, today);
    expect(view.next.get(sport)).toEqual({ taskId: sooner, title: "Acheter des chaussures", dueOn: "2027-07-05" });
    expect(view.withoutNext).toBe(2);
    await setTaskStatus(db.pool, sooner, "done", "owner", today);
    view = await loadPilotage(db.pool, today);
    expect(view.next.get(sport)!.taskId).toBe(later);
    await setTaskStatus(db.pool, later, "cancelled", "owner", today);
    expect((await loadPilotage(db.pool, today)).next.has(sport)).toBe(false);

    // Par la couche d'actions, sur un objectif de carrière ; la tâche existe dans Tâches.
    const { id } = (await runAction(db.pool, { kind: "owner" }, "objectives.next_action.add", {
      objectiveId: career,
      title: "Demander un entretien",
    })) as {
      id: string;
    };
    expect((await getTask(db.pool, id, today))!.title).toBe("Demander un entretien");
    // Un élément qui n'est pas un objectif est refusé.
    const plain = await createTask(db.pool, { title: "Tâche fictive" }, "owner");
    await expect(addNextAction(db.pool, { objectiveId: plain.id, title: "X" }, "owner")).rejects.toThrow(/introuvable/);
    const event = (await listEvents(db.pool, { type: "objective.next_action_set", itemId: career }))[0]!;
    expect(event.payload).toEqual({ kind: "career_goal" });
  });

  it("bilan du mois : le texte et la photo du jour ; refait, il remplace ; seulement ce mois-ci ou le précédent", async () => {
    const first = await saveReview(db.pool, { note: "Bon début fictif" }, "owner", today);
    expect(first).toMatchObject({
      month: "2027-07-01",
      note: "Bon début fictif",
      active: 3,
      behind: 1,
      onTrack: 1,
      ahead: 0,
      achieved: 0,
      reviewedOn: today,
    });
    await saveReview(db.pool, { month: "2027-06-15", note: null }, "owner", today);
    await saveReview(db.pool, { note: "Texte corrigé" }, "owner", "2027-07-20");
    const reviews = await listReviews(db.pool);
    expect(reviews.map((r) => [r.month, r.note, r.reviewedOn])).toEqual([
      ["2027-07-01", "Texte corrigé", "2027-07-20"],
      ["2027-06-01", null, today],
    ]);
    await expect(saveReview(db.pool, { month: "2027-04-01" }, "owner", today)).rejects.toThrow(/mois en cours/);
    await expect(saveReview(db.pool, { month: "2027-08-01" }, "owner", today)).rejects.toThrow(/mois en cours/);
    expect(await loadPilotage(db.pool, today)).toMatchObject({ currentDone: true, previousDone: true });
    const events = JSON.stringify((await listEvents(db.pool, { type: "objective.review_saved" })).map((e) => e.payload));
    expect(events).toContain("2027-07-01");
    for (const secret of ["fictif", "corrigé"]) expect(events).not.toContain(secret);
    await runAction(db.pool, { kind: "owner" }, "objectives.review.save", { note: "Par une action" });
  });
});
