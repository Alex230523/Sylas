import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { listLinks } from "@/lib/items/links";
import { createPerson } from "@/domains/crm/people";
import { composeTask } from "@/domains/tasks/compose";
import { createProject } from "@/domains/tasks/projects";
import { createTask, getTask, listUnscheduledTasks, setTaskStatus, taskKpis } from "@/domains/tasks/tasks";
import { addDays, localDate } from "@/lib/time";
import { createTestDatabase, type TestDatabase } from "../support/database";

/**
 * La tâche détaillée et le carnet (17 décembre) : personnes et sous-tâches
 * écrites d'un coup, la tâche qui se coche avec sa dernière sous-tâche, le
 * carnet des tâches sans créneau, et les chiffres par projet.
 */
let db: TestDatabase;
// Les chiffres comparent à l'heure réelle de la base (`completed_at = now()`) : on part donc du vrai jour.
const today = localDate();
const day = (offset: number) => addDays(today, offset);

// Les listes cachent les sous-tâches sans date (elles vivent dans leur tâche) : on les relit directement.
async function subtasksOf(parentId: string) {
  const ids = (await db.pool.query<{ item_id: string }>(`SELECT item_id FROM tasks WHERE parent_task_id = $1`, [parentId])).rows;
  return Promise.all(ids.map(async (r) => (await getTask(db.pool, r.item_id, today))!));
}

beforeAll(async () => {
  db = await createTestDatabase("tasks_compose");
});
afterAll(async () => {
  await db?.drop();
});

describe("tâche détaillée", () => {
  it("écrit la tâche, ses personnes et ses sous-tâches dans une seule transaction", async () => {
    const lea = await createPerson(db.pool, { givenName: "Léa", familyName: "Exemple" }, "owner");
    const tom = await createPerson(db.pool, { givenName: "Tom", familyName: "Exemple" }, "owner");
    const project = await createProject(db.pool, { title: "Dossier de subside" }, "owner");

    const task = await composeTask(
      db.pool,
      { title: "Déposer le dossier", projectId: project.id, dueOn: day(16), estimateMinutes: 90 },
      {
        people: [lea.id],
        subtasks: [
          { title: "Rassembler les factures", dueOn: day(6), estimateMinutes: 30, people: [tom.id] },
          { title: "Relire le formulaire" },
        ],
      },
      "owner",
    );
    expect(task).toMatchObject({ title: "Déposer le dossier", projectId: project.id, estimateMinutes: 90 });
    const links = await listLinks(db.pool, task.id);
    expect(links.filter((l) => l.relation === "involves").map((l) => l.item.id)).toEqual([lea.id]);

    const subtasks = await subtasksOf(task.id);
    expect(subtasks.map((s) => s.title).sort()).toEqual(["Rassembler les factures", "Relire le formulaire"]);
    // Une sous-tâche suit le projet de sa tâche.
    expect(subtasks.every((s) => s.projectId === project.id)).toBe(true);
    const gather = subtasks.find((s) => s.title === "Rassembler les factures")!;
    expect(gather).toMatchObject({ dueOn: day(6), estimateMinutes: 30 });
    const gatherLinks = await listLinks(db.pool, gather.id);
    expect(gatherLinks.filter((l) => l.relation === "involves").map((l) => l.item.id)).toEqual([tom.id]);
  });

  it("refuse tout si une personne n'existe pas : ni tâche, ni sous-tâche", async () => {
    const count = async () => (await db.pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM tasks`)).rows[0]!.n;
    const before = await count();
    await expect(
      composeTask(
        db.pool,
        { title: "Tâche fantôme" },
        { people: ["00000000-0000-4000-8000-000000000000"], subtasks: [{ title: "Sous-tâche fantôme" }] },
        "owner",
      ),
    ).rejects.toThrow(/personne/);
    expect(await count()).toBe(before);
  });

  it("coche la tâche quand sa dernière sous-tâche est faite, pas avant", async () => {
    const parent = await composeTask(
      db.pool,
      { title: "Préparer le voyage" },
      { subtasks: [{ title: "Réserver le train" }, { title: "Faire le sac" }] },
      "owner",
    );
    const subs = await subtasksOf(parent.id);
    await setTaskStatus(db.pool, subs[0]!.id, "done", "owner", today);
    expect((await getTask(db.pool, parent.id, today))!.status).toBe("todo");
    await setTaskStatus(db.pool, subs[1]!.id, "done", "owner", today);
    expect((await getTask(db.pool, parent.id, today))!.status).toBe("done");
  });

  it("une sous-tâche annulée ne retient pas la tâche", async () => {
    const parent = await composeTask(
      db.pool,
      { title: "Ranger la cave" },
      { subtasks: [{ title: "Vider" }, { title: "Peindre" }] },
      "owner",
    );
    const subs = await subtasksOf(parent.id);
    await setTaskStatus(db.pool, subs.find((t) => t.title === "Peindre")!.id, "cancelled", "owner", today);
    expect((await getTask(db.pool, parent.id, today))!.status).toBe("todo");
    await setTaskStatus(db.pool, subs.find((t) => t.title === "Vider")!.id, "done", "owner", today);
    expect((await getTask(db.pool, parent.id, today))!.status).toBe("done");
  });
});

describe("carnet de l'agenda", () => {
  it("garde les tâches sans jour à venir ni heure, les sans-échéance d'abord", async () => {
    await createTask(db.pool, { title: "Carnet : sans date" }, "owner");
    await createTask(db.pool, { title: "Carnet : échéance", dueOn: day(8) }, "owner");
    await createTask(db.pool, { title: "Carnet : prévue demain", plannedOn: day(1) }, "owner");
    await createTask(db.pool, { title: "Carnet : prévue hier", plannedOn: day(-1) }, "owner");
    await createTask(db.pool, { title: "Carnet : à heure fixe", dueOn: day(8), dueTime: "10:00" }, "owner");

    const titles = (await listUnscheduledTasks(db.pool, today)).map((t) => t.title).filter((t) => t.startsWith("Carnet"));
    expect(titles).toContain("Carnet : sans date");
    expect(titles).toContain("Carnet : prévue hier");
    expect(titles).not.toContain("Carnet : prévue demain");
    expect(titles).not.toContain("Carnet : à heure fixe");
    expect(titles.indexOf("Carnet : sans date")).toBeLessThan(titles.indexOf("Carnet : échéance"));
  });
});

describe("chiffres des tâches", () => {
  it("compte ce qui reste, ce qui est fait et le temps par projet", async () => {
    const project = await createProject(db.pool, { title: "Chiffres" }, "owner");
    await createTask(db.pool, { title: "Chiffres : en retard", projectId: project.id, dueOn: day(-3), estimateMinutes: 60 }, "owner");
    await createTask(db.pool, { title: "Chiffres : à faire", projectId: project.id, estimateMinutes: 30 }, "owner");
    const done = await createTask(db.pool, { title: "Chiffres : faite", projectId: project.id, estimateMinutes: 45 }, "owner");
    await setTaskStatus(db.pool, done.id, "done", "owner", today);

    const kpis = await taskKpis(db.pool, today);
    expect(kpis.overdue).toBeGreaterThanOrEqual(1);
    expect(kpis.doneWeek).toBeGreaterThanOrEqual(1);
    expect(kpis.minutesOpen).toBeGreaterThanOrEqual(90);
    expect(kpis.projects.find((p) => p.id === project.id)).toMatchObject({
      title: "Chiffres",
      open: 2,
      done30: 1,
      minutesOpen: 90,
      minutesDone30: 45,
    });
  });
});
