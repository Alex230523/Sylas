import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runAction } from "@/actions/run";
import { listEvents } from "@/lib/events/events";
import { archiveItem, getItem } from "@/lib/items/items";
import {
  careerFrames,
  createCareerGoal,
  getCareerGoal,
  listCareerGoals,
  removeCareerGoal,
  updateCareerGoal,
} from "@/domains/objectives/career";
import { loadObjectives } from "@/domains/objectives/overview";
import { createProject } from "@/domains/tasks/projects";
import { createTestDatabase, type TestDatabase } from "../support/database";

/**
 * Objectifs de carrière (ADR 0076) contre une vraie base : cadre « Mon emploi »,
 * cadre d'un projet, mesure tenue à la main, atteint, projet disparu, retrait.
 * Titres fictifs.
 */
let db: TestDatabase;
const today = "2027-03-15";

beforeAll(async () => {
  db = await createTestDatabase("objectifs_carriere");
});

afterAll(async () => {
  await db?.drop();
});

describe("objectifs de carrière", () => {
  let jobGoal: string;
  let projectGoal: string;
  let projectId: string;

  it("dans l'emploi : sans projet, commencé aujourd'hui ; événement sans contenu", async () => {
    jobGoal = await createCareerGoal(db.pool, { title: "Obtenir une promotion fictive", targetOn: "2027-12-31" }, "owner", today);
    expect(await getCareerGoal(db.pool, jobGoal)).toMatchObject({
      frame: "job",
      projectId: null,
      status: "active",
      startsOn: today,
      targetOn: "2027-12-31",
      target: null,
      percent: null,
    });
    expect((await getItem(db.pool, jobGoal))!.kind).toBe("career_goal");
    const event = (await listEvents(db.pool, { type: "objective.career_changed", itemId: jobGoal }))[0]!;
    expect(event.payload).toEqual({ action: "created", frame: "job" });
  });

  it("dans un projet : le cadre porte le nom du projet ; un projet inconnu est refusé", async () => {
    const project = await createProject(db.pool, { title: "Atelier fictif" }, "owner");
    projectId = project.id;
    projectGoal = await createCareerGoal(
      db.pool,
      { title: "Dix clients", projectId, target: 10, unit: "clients", startsOn: "2027-01-01", targetOn: "2027-12-31" },
      "owner",
      today,
    );
    expect(await getCareerGoal(db.pool, projectGoal)).toMatchObject({
      frame: "project",
      projectId,
      projectTitle: "Atelier fictif",
      value: 0,
      percent: 0,
    });
    await expect(
      createCareerGoal(db.pool, { title: "X", projectId: "00000000-0000-4000-8000-000000000000" }, "owner", today),
    ).rejects.toThrow(/projet/);
    await expect(createCareerGoal(db.pool, { title: "X", startsOn: "2027-05-01", targetOn: "2027-04-01" }, "owner", today)).rejects.toThrow(
      /échéance/,
    );
    const frames = careerFrames(await listCareerGoals(db.pool));
    expect(frames.map((f) => [f.title, f.goals.length])).toEqual([
      ["Mon emploi", 1],
      ["Atelier fictif", 1],
    ]);
  });

  it("la mesure se tient à la main ; un champ absent ne change pas ; dans l'aperçu avec son rythme", async () => {
    await updateCareerGoal(db.pool, projectGoal, { value: 1 }, "owner", today);
    expect(await getCareerGoal(db.pool, projectGoal)).toMatchObject({
      value: 1,
      target: 10,
      unit: "clients",
      percent: 10,
      targetOn: "2027-12-31",
    });
    const cards = (await loadObjectives(db.pool, today)).cards.filter((c) => c.area === "carriere");
    expect(cards.find((c) => c.id === projectGoal)).toMatchObject({ origin: "Atelier fictif", detail: "1 sur 10 clients", pace: "behind" });
    // Sans mesure : pas de rythme inventé.
    expect(cards.find((c) => c.id === jobGoal)).toMatchObject({ origin: "Mon emploi", percent: null, pace: null });
  });

  it("atteint : daté une fois ; rouvert : la date s'efface ; par la couche d'actions", async () => {
    await updateCareerGoal(db.pool, projectGoal, { status: "achieved" }, "owner", "2027-04-02");
    await updateCareerGoal(db.pool, projectGoal, { value: 10 }, "owner", "2027-05-01");
    expect(await getCareerGoal(db.pool, projectGoal)).toMatchObject({ status: "achieved", achievedOn: "2027-04-02", percent: 100 });
    await updateCareerGoal(db.pool, projectGoal, { status: "active" }, "owner", today);
    expect(await getCareerGoal(db.pool, projectGoal)).toMatchObject({ status: "active", achievedOn: null });
    const created = (await runAction(db.pool, { kind: "owner" }, "objectives.career.create", { title: "Par une action" })) as {
      id: string;
    };
    await runAction(db.pool, { kind: "owner" }, "objectives.career.remove", { id: created.id });
    expect(await getCareerGoal(db.pool, created.id)).toBeNull();
  });

  it("le projet disparaît : l'objectif reste, « sans projet » ; retirer archive l'objectif", async () => {
    await archiveItem(db.pool, projectId, "owner");
    expect(await getCareerGoal(db.pool, projectGoal)).toMatchObject({ frame: "project", projectId: null, projectTitle: null });
    expect(careerFrames(await listCareerGoals(db.pool)).map((f) => f.title)).toEqual(["Mon emploi", "Sans projet"]);
    await removeCareerGoal(db.pool, projectGoal, "owner");
    expect(await getCareerGoal(db.pool, projectGoal)).toBeNull();
    await expect(removeCareerGoal(db.pool, projectGoal, "owner")).rejects.toThrow(/introuvable/);
    const events = JSON.stringify((await listEvents(db.pool, { type: "objective.career_changed" })).map((e) => e.payload));
    for (const secret of ["clients", "Atelier", "promotion"]) expect(events).not.toContain(secret);
  });
});
