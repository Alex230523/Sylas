import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runAction } from "@/actions/run";
import { listEvents } from "@/lib/events/events";
import { getItem } from "@/lib/items/items";
import { linkItems } from "@/lib/items/links";
import {
  addLearningStep,
  addLearningTask,
  addLearningTime,
  createLearning,
  getLearning,
  listLearning,
  removeLearning,
  removeLearningStep,
  removeLearningTime,
  updateLearning,
  updateLearningStep,
} from "@/domains/objectives/learning";
import { loadObjectives } from "@/domains/objectives/overview";
import { createTask, getTask } from "@/domains/tasks/tasks";
import { createTestDatabase, type TestDatabase } from "../support/database";

/**
 * Apprendre (ADR 0075) contre une vraie base : liste d'envies, début, plan,
 * temps saisi et séances de concentration des tâches reliées, acquis, retrait.
 * Titres fictifs.
 */
let db: TestDatabase;
const today = "2027-03-15";

beforeAll(async () => {
  db = await createTestDatabase("objectifs_apprendre");
});

afterAll(async () => {
  await db?.drop();
});

/** Une séance de concentration terminée sur une tâche : prévue 30 min, arrêtée avec `left` secondes restantes. */
async function endedFocus(taskId: string, left: number): Promise<void> {
  await db.pool.query(
    `INSERT INTO focus_sessions (task_id, started_at, planned_seconds, remaining_seconds, ended_at, outcome)
     VALUES ($1, now() - interval '1 hour', 1800, $2, now(), 'stopped')`,
    [taskId, left],
  );
}

describe("apprendre", () => {
  let id: string;

  it("une envie : un élément « learning », sans date, hors de l'aperçu ; événement sans contenu", async () => {
    id = await createLearning(db.pool, { title: "Langue fictive", aim: "Tenir une conversation", kind: "skill" }, "owner", today);
    const goal = (await getLearning(db.pool, id))!;
    expect(goal).toMatchObject({
      title: "Langue fictive",
      aim: "Tenir une conversation",
      stage: "wish",
      startedOn: null,
      minutes: 0,
      percent: null,
    });
    expect((await getItem(db.pool, id))!).toMatchObject({ kind: "learning", context_id: "perso" });
    const event = (await listEvents(db.pool, { type: "objective.learning_changed", itemId: id }))[0]!;
    expect(event.payload).toEqual({ part: "goal", action: "created", kind: "skill" });
    expect(JSON.stringify(event.payload)).not.toContain("fictive");
    expect((await loadObjectives(db.pool, today)).cards).toEqual([]);
  });

  it("commencer date le début ; durée visée et échéance ; une échéance avant le début est refusée", async () => {
    await updateLearning(db.pool, id, { stage: "active", targetHours: 10, targetOn: "2027-06-15" }, "owner", today);
    expect(await getLearning(db.pool, id)).toMatchObject({
      stage: "active",
      startedOn: today,
      targetOn: "2027-06-15",
      targetHours: 10,
      percent: 0,
    });
    await expect(updateLearning(db.pool, id, { targetOn: "2027-01-01" }, "owner", today)).rejects.toThrow(/échéance/);
    // Un champ absent ne change pas.
    await updateLearning(db.pool, id, { title: "Langue fictive, niveau B1" }, "owner", today);
    expect(await getLearning(db.pool, id)).toMatchObject({
      title: "Langue fictive, niveau B1",
      targetHours: 10,
      stage: "active",
      aim: "Tenir une conversation",
    });
  });

  it("plan : étapes dans l'ordre, cochées une fois, décochées, retirées", async () => {
    const first = await addLearningStep(db.pool, id, { label: "Alphabet et sons" }, "owner", today);
    const second = await addLearningStep(db.pool, id, { label: "Cent mots", dueOn: "2027-04-01" }, "owner", today);
    const third = await addLearningStep(db.pool, id, { label: "Étape en trop" }, "owner", today);
    await updateLearningStep(db.pool, first, { done: true }, "owner", today);
    // Recocher plus tard ne change pas la date.
    await updateLearningStep(db.pool, first, { done: true }, "owner", "2027-03-20");
    await removeLearningStep(db.pool, third, "owner");
    let goal = (await getLearning(db.pool, id))!;
    expect(goal.steps.map((s) => [s.label, s.dueOn, s.doneOn])).toEqual([
      ["Alphabet et sons", null, today],
      ["Cent mots", "2027-04-01", null],
    ]);
    expect(goal).toMatchObject({ stepsDone: 1, stepsTotal: 2, nextStep: "Cent mots" });
    await updateLearningStep(db.pool, first, { done: false, label: "Alphabet" }, "owner", today);
    goal = (await getLearning(db.pool, id))!;
    expect(goal.steps[0]).toMatchObject({ label: "Alphabet", doneOn: null });
    await updateLearningStep(db.pool, second, { dueOn: null }, "owner", today);
    expect((await getLearning(db.pool, id))!.steps[1]!.dueOn).toBeNull();
    await expect(updateLearningStep(db.pool, third, { done: true }, "owner", today)).rejects.toThrow(/introuvable/);
  });

  it("temps : saisi à la main, plus les séances de concentration terminées des tâches reliées, une fois chacune", async () => {
    const manual = await addLearningTime(db.pool, id, { minutes: 90, spentOn: "2027-03-10", note: "Cours du soir" }, "owner", today);
    await addLearningTime(db.pool, id, { minutes: 30 }, "owner", today);
    await expect(addLearningTime(db.pool, id, { minutes: 30, spentOn: "2027-03-16" }, "owner", today)).rejects.toThrow(/pas encore/);

    const taskId = await addLearningTask(db.pool, id, { title: "Réviser le vocabulaire" }, "owner");
    expect((await getTask(db.pool, taskId, today))!.title).toBe("Réviser le vocabulaire");
    // Une tâche existante, reliée à la main dans l'autre sens et par deux relations : comptée une fois.
    const other = await createTask(db.pool, { title: "Écouter un podcast" }, "owner");
    await linkItems(db.pool, { fromItemId: id, toItemId: other.id, relation: "related" }, "owner");
    await linkItems(db.pool, { fromItemId: other.id, toItemId: id, relation: "follows_up" }, "owner");
    // Une tâche sans lien ne compte pas.
    const unrelated = await createTask(db.pool, { title: "Sans rapport" }, "owner");

    await endedFocus(taskId, 300); // 25 min
    await endedFocus(other.id, 0); // 30 min
    await endedFocus(unrelated.id, 0);
    // Une séance encore ouverte ne compte pas.
    await db.pool.query(`INSERT INTO focus_sessions (task_id, planned_seconds, ends_at) VALUES ($1, 1800, now() + interval '20 minutes')`, [
      taskId,
    ]);

    const goal = (await getLearning(db.pool, id))!;
    expect(goal).toMatchObject({ manualMinutes: 120, focusMinutes: 55, minutes: 175, percent: 29 });
    expect(goal.time.map((t) => [t.spentOn, t.minutes, t.note])).toEqual([
      [today, 30, null],
      ["2027-03-10", 90, "Cours du soir"],
    ]);
    expect(goal.tasks.map((t) => [t.title, t.focusMinutes])).toEqual([
      ["Réviser le vocabulaire", 25],
      ["Écouter un podcast", 30],
    ]);
    await removeLearningTime(db.pool, manual, "owner");
    expect((await getLearning(db.pool, id))!.manualMinutes).toBe(30);
    expect((await listLearning(db.pool)).find((g) => g.id === id)!.minutes).toBe(85);
  });

  it("dans l'aperçu : une carte « Apprendre » avec son rythme", async () => {
    const card = (await loadObjectives(db.pool, today)).cards.find((c) => c.id === id)!;
    expect(card).toMatchObject({
      area: "perso",
      origin: "Apprendre",
      status: "active",
      percent: 14,
      href: `/objectifs/perso/apprendre/${id}`,
    });
    expect(card.detail).toBe("1 h 25 sur 10 h · 0 sur 2 étapes");
    // Commencé aujourd'hui : rien n'est encore attendu.
    expect(card.pace).toBe("ahead");
    expect((await loadObjectives(db.pool, "2027-06-01")).cards.find((c) => c.id === id)!.pace).toBe("behind");
  });

  it("acquis date la fin ; rouvrir l'efface ; les actions passent par la couche d'actions", async () => {
    await updateLearning(db.pool, id, { stage: "done" }, "owner", "2027-05-02");
    let goal = (await getLearning(db.pool, id))!;
    expect(goal.stage).toBe("done");
    expect(goal.finishedOn).toBe("2027-05-02");
    expect(goal.percent).toBe(100);
    await updateLearning(db.pool, id, { stage: "active" }, "owner", today);
    goal = (await getLearning(db.pool, id))!;
    expect(goal).toMatchObject({ stage: "active", finishedOn: null });
    const created = (await runAction(db.pool, { kind: "owner" }, "objectives.learning.create", {
      title: "Domaine fictif",
      kind: "domain",
    })) as { id: string };
    expect((await getLearning(db.pool, created.id))!.kind).toBe("domain");
  });

  it("retirer archive l'apprentissage ; ses tâches restent", async () => {
    const tasks = (await getLearning(db.pool, id))!.tasks;
    await removeLearning(db.pool, id, "owner");
    expect(await getLearning(db.pool, id)).toBeNull();
    expect((await listLearning(db.pool)).map((g) => g.id)).not.toContain(id);
    expect(await getTask(db.pool, tasks[0]!.id, today)).not.toBeNull();
    await expect(removeLearning(db.pool, id, "owner")).rejects.toThrow(/introuvable/);
    const events = await listEvents(db.pool, { type: "objective.learning_changed", itemId: id });
    expect(events.some((e) => JSON.stringify(e.payload).match(/Langue|Alphabet|Cours/))).toBe(false);
  });
});
