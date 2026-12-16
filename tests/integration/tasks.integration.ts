import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { listEvents } from "@/lib/events/events";
import { listLinks } from "@/lib/items/links";
import { listAudit } from "@/lib/audit/audit";
import {
  archiveTask,
  completedPerWeek,
  countTaskViews,
  createTask,
  getTask,
  listTasks,
  setTaskStatus,
  topPriorities,
  updateTask,
} from "@/domains/tasks/tasks";
import { createProject, listProjects, updateProject } from "@/domains/tasks/projects";
import { createCategory, listCategories, updateCategory } from "@/domains/tasks/categories";
import { applyTemplates, listTemplates, saveTemplate } from "@/domains/tasks/templates";
import { generateDeadlineTasks, listDeadlines, saveDeadline } from "@/domains/tasks/deadlines";
import { authenticateCaptureToken, captureTask, createCaptureToken, listCaptureTokens, revokeCaptureToken } from "@/domains/tasks/capture";
import { createTestDatabase, type TestDatabase } from "../support/database";

/**
 * Module Tâches sur une vraie base : vues, états, récurrences, sous-tâches,
 * projets, modèles de préparation, échéances récurrentes, jetons de capture.
 */
let db: TestDatabase;
const today = "2026-11-02"; // un lundi

beforeAll(async () => {
  db = await createTestDatabase("tasks");
});
afterAll(async () => {
  await db?.drop();
});

describe("tâches et vues", () => {
  it("crée une tâche (élément + événement) et la range dans les bonnes vues", async () => {
    const urgent = await createTask(db.pool, { title: "Payer la facture", importance: 3, dueOn: "2026-11-01", contextId: "pret" }, "owner");
    expect(urgent).toMatchObject({ title: "Payer la facture", status: "todo", contextLabel: "Prêt", importance: 3 });
    await createTask(db.pool, { title: "Idée à trier", status: "inbox" }, "owner");
    await createTask(db.pool, { title: "Attendre le devis", status: "waiting", waitingFor: "Garage" }, "owner");
    await createTask(db.pool, { title: "Apprendre le piano", status: "someday" }, "owner");
    await createTask(db.pool, { title: "Préparer la réunion", dueOn: "2026-11-06" }, "owner");

    const todayView = await listTasks(db.pool, { view: "aujourdhui", today });
    expect(todayView.map((t) => t.title)).toEqual(["Payer la facture"]);
    expect(todayView[0]!.urgencyLevel).toBe("critique");
    const counts = await countTaskViews(db.pool, today);
    expect(counts).toMatchObject({ aujourdhui: 1, "a-trier": 1, "en-attente": 1, "un-jour": 1, "a-venir": 1, contextes: 2 });
    expect((await topPriorities(db.pool, today)).map((t) => t.title)).toEqual(["Payer la facture", "Préparer la réunion"]);

    const created = await listEvents(db.pool, { itemId: urgent.id });
    expect(created.map((e) => e.type)).toContain("item.created");
  });

  it("modifie une tâche avec un seul événement listant les champs changés", async () => {
    const task = await createTask(db.pool, { title: "Écrire au club", dueOn: "2026-11-10", dueTime: "09:00" }, "owner");
    const updated = await updateTask(db.pool, task.id, { title: "Écrire au club (relance)", dueOn: null, importance: 4 }, "owner", today);
    expect(updated).toMatchObject({ title: "Écrire au club (relance)", dueOn: null, dueTime: null, importance: 4 });
    const updates = (await listEvents(db.pool, { itemId: task.id })).filter((e) => e.type === "item.updated");
    expect(updates).toHaveLength(1);
    expect(updates[0]!.payload).toEqual({ fields: ["title", "importance", "dueOn", "dueTime"] });
    await expect(updateTask(db.pool, task.id, { projectId: "00000000-0000-4000-8000-000000000000" }, "owner")).rejects.toMatchObject({
      code: "INVALID_INPUT",
      message: "projet introuvable",
    });
    await expect(createTask(db.pool, { title: "x", dueTime: "10:00" }, "owner")).rejects.toThrow();
  });

  it("termine les sous-tâches avec leur tâche, et archive l'arbre entier", async () => {
    const parent = await createTask(db.pool, { title: "Déménager", contextId: "perso" }, "owner");
    const sub1 = await createTask(db.pool, { title: "Cartons", parentTaskId: parent.id }, "owner");
    await createTask(db.pool, { title: "Camion", parentTaskId: parent.id }, "owner");
    expect(sub1.contextId).toBe("perso");
    expect((await getTask(db.pool, parent.id))!.subtasksOpen).toBe(2);
    await setTaskStatus(db.pool, parent.id, "done", "owner", today);
    const subs = await listTasks(db.pool, { parentTaskId: parent.id });
    expect(subs.every((s) => s.status === "done" && s.completedAt)).toBe(true);
    await archiveTask(db.pool, parent.id, "owner");
    expect(await getTask(db.pool, sub1.id)).toBeUndefined();
  });

  it("crée l'occurrence suivante d'une tâche récurrente, avec ses sous-tâches remises à faire", async () => {
    const weekly = await createTask(
      db.pool,
      { title: "Sortir les poubelles", dueOn: "2026-10-27", recurrence: "FREQ=WEEKLY;BYDAY=TU", contextId: "perso" },
      "owner",
    );
    await createTask(db.pool, { title: "Bac jaune", parentTaskId: weekly.id }, "owner");
    const done = await setTaskStatus(db.pool, weekly.id, "done", "owner", today);
    expect(done.status).toBe("done");
    const completed = (await listEvents(db.pool, { itemId: weekly.id })).find((e) => e.type === "task.completed")!;
    const nextId = String(completed.payload.nextTaskId);
    const nextTask = (await getTask(db.pool, nextId, today))!;
    // En retard d'une semaine : la suivante est le prochain mardi APRÈS aujourd'hui, pas une date passée.
    expect(nextTask).toMatchObject({
      title: "Sortir les poubelles",
      dueOn: "2026-11-03",
      status: "todo",
      recurrence: "FREQ=WEEKLY;BYDAY=TU",
    });
    expect(nextTask.subtasksTotal).toBe(1);
    const links = await listLinks(db.pool, nextId);
    expect(links.map((l) => l.relation)).toContain("created_from");
    // Rouvrir puis refermer ne crée pas une deuxième suivante.
    await setTaskStatus(db.pool, weekly.id, "todo", "owner", today);
    await setTaskStatus(db.pool, weekly.id, "done", "owner", today);
    const series = (await listTasks(db.pool, { view: "contextes", today })).filter((t) => t.title === "Sortir les poubelles");
    expect(series.length).toBe(2);
  });

  it("compte les tâches faites par semaine locale, semaines vides comprises", async () => {
    const weeks = await completedPerWeek(db.pool, "2026-12-09", 3);
    expect(weeks.map((w) => w.week)).toEqual(["2026-11-23", "2026-11-30", "2026-12-07"]);
    const before = weeks[2]!.count;
    const task = await createTask(db.pool, { title: "Tâche faite pour le graphique" }, "owner");
    await setTaskStatus(db.pool, task.id, "done", "owner", "2026-12-09");
    // Lundi 7 décembre à 0 h 30, heure de Bruxelles : encore dans la semaine du 7, pas celle du 30 novembre.
    await db.pool.query(`UPDATE tasks SET completed_at = '2026-12-06T23:30:00Z' WHERE item_id = $1`, [task.id]);
    const after = await completedPerWeek(db.pool, "2026-12-09", 3);
    expect(after[2]!.count).toBe(before + 1);
    expect(after[0]!.count).toBe(0);
  });
});

describe("projets et catégories", () => {
  it("crée projets et sous-projets, compte leurs tâches, refuse un troisième niveau", async () => {
    const club = await createProject(db.pool, { title: "Saison 2027", contextId: "tigerstorm" }, "owner");
    const sub = await createProject(db.pool, { title: "Subside", parentProjectId: club.id }, "owner");
    await expect(createProject(db.pool, { title: "Trop profond", parentProjectId: sub.id }, "owner")).rejects.toMatchObject({
      code: "INVALID_INPUT",
    });
    const t = await createTask(db.pool, { title: "Dossier subside", projectId: sub.id }, "owner");
    expect(t.projectTitle).toBe("Subside");
    // Sans contexte précisé, la tâche prend celui de son projet (ici aucun) ; le sous-projet a le sien.
    const projects = await listProjects(db.pool);
    expect(projects.find((p) => p.id === sub.id)).toMatchObject({ parentTitle: "Saison 2027", openTasks: 1 });
    const closed = await updateProject(db.pool, club.id, { status: "done" }, "owner");
    expect(closed.status).toBe("done");
    expect((await listProjects(db.pool)).some((p) => p.id === club.id)).toBe(false);
  });

  it("gère les catégories du menu déroulant", async () => {
    expect((await listCategories(db.pool)).map((c) => c.id)).toContain("administratif");
    await createCategory(db.pool, { id: "lectures", label: "Lectures" }, "owner");
    await expect(createCategory(db.pool, { id: "lectures", label: "Doublon" }, "owner")).rejects.toMatchObject({ code: "CONFLICT" });
    await updateCategory(db.pool, "lectures", { archived: true }, "owner");
    expect((await listCategories(db.pool)).some((c) => c.id === "lectures")).toBe(false);
    expect((await listCategories(db.pool, { includeArchived: true })).find((c) => c.id === "lectures")?.archived).toBe(true);
  });
});

describe("modèles de préparation et de suivi", () => {
  it("applique « Match Tigerstorm » une seule fois, avec des tâches liées à l'événement", async () => {
    const templates = await listTemplates(db.pool);
    expect(templates.find((t) => t.name === "Match Tigerstorm")).toMatchObject({ enabled: true, contextId: "tigerstorm" });
    expect(templates.find((t) => t.name === "Réunion")?.enabled).toBe(false);

    const event = await createTask(db.pool, { title: "Événement simulé" }, "owner"); // n'importe quel élément fait l'affaire comme cible
    const occurrence = {
      eventItemId: event.id,
      title: "Match vs Équipe B",
      contextId: "tigerstorm",
      startsAt: new Date("2026-11-08T13:00:00Z"),
      cancelled: false,
    };
    expect(await applyTemplates(db.pool, occurrence, "automation:test")).toBe(3);
    expect(await applyTemplates(db.pool, occurrence, "automation:test")).toBe(0);
    const links = await listLinks(db.pool, event.id);
    expect(links.filter((l) => l.relation === "prepares")).toHaveLength(2);
    expect(links.filter((l) => l.relation === "follows_up")).toHaveLength(1);
    const prep = await listTasks(db.pool, { view: "contextes", today, contextId: "tigerstorm" });
    expect(prep.map((t) => [t.title, t.dueOn])).toEqual(
      expect.arrayContaining([
        ["Organiser le transport · Match vs Équipe B", "2026-11-05"],
        ["Préparer le matériel · Match vs Équipe B", "2026-11-07"],
        ["Compte rendu du match · Match vs Équipe B", "2026-11-09"],
      ]),
    );
    expect(
      await applyTemplates(db.pool, { ...occurrence, cancelled: true, startsAt: new Date("2026-11-15T13:00:00Z") }, "automation:test"),
    ).toBe(0);
  });

  it("enregistre un modèle personnalisé et ses étapes", async () => {
    const saved = await saveTemplate(
      db.pool,
      null,
      {
        name: "Voyage",
        keywords: ["vol", "voyage"],
        steps: [
          { title: "Préparer la valise", offsetDays: -1 },
          { title: "Notes de frais", offsetDays: 2, importance: 1 },
        ],
      },
      "owner",
    );
    expect(saved.steps.map((s) => s.offsetDays)).toEqual([-1, 2]);
    await expect(
      saveTemplate(db.pool, null, { name: "Vide", keywords: [], steps: [{ title: "x", offsetDays: 0 }] }, "owner"),
    ).rejects.toThrow();
  });
});

describe("échéances récurrentes", () => {
  it("crée la tâche quand l'échéance entre dans son délai, une seule fois", async () => {
    const deadline = await saveDeadline(
      db.pool,
      null,
      {
        title: "Assemblée générale de l'ASBL",
        firstDueOn: "2026-06-30",
        recurrence: "FREQ=YEARLY",
        leadDays: 30,
        contextId: "tigerstorm",
        categoryId: "administratif",
      },
      "owner",
    );
    expect(deadline.nextDueOn).toBe("2027-06-30");
    expect(await generateDeadlineTasks(db.pool, "automation:test", "2027-05-15")).toBe(0);
    expect(await generateDeadlineTasks(db.pool, "automation:test", "2027-06-01")).toBe(1);
    expect(await generateDeadlineTasks(db.pool, "automation:test", "2027-06-02")).toBe(0);
    const task = (await listTasks(db.pool, { view: "contextes", today: "2027-06-01", contextId: "tigerstorm" })).find((t) =>
      t.title.startsWith("Assemblée générale"),
    )!;
    expect(task).toMatchObject({ dueOn: "2027-06-30", importance: 3, categoryLabel: "Administratif" });
    expect((await listDeadlines(db.pool, "2027-07-01"))[0]!.nextDueOn).toBe("2028-06-30");
  });
});

describe("capture rapide et jetons", () => {
  it("ne garde que l'empreinte du jeton, l'accepte puis le refuse une fois révoqué", async () => {
    const { token, record } = await createCaptureToken(db.pool, { label: "iPhone" }, "owner");
    expect(token).toMatch(/^sylas_cap_/);
    const stored = await db.pool.query<{ token_hash: string }>(`SELECT token_hash FROM capture_tokens WHERE id = $1`, [record.id]);
    expect(stored.rows[0]!.token_hash).not.toContain(token);
    expect(await authenticateCaptureToken(db.pool, token)).toMatchObject({ id: record.id });
    expect(await authenticateCaptureToken(db.pool, `${token}x`)).toBeNull();

    const task = await captureTask(db.pool, { text: "Rappeler le kiné demain 10h #perso" }, { via: "shortcut", actor: "owner", today });
    expect(task).toMatchObject({ title: "Rappeler le kiné", status: "inbox", dueOn: "2026-11-03", dueTime: "10:00", contextId: "perso" });

    await revokeCaptureToken(db.pool, record.id, "owner");
    expect(await authenticateCaptureToken(db.pool, token)).toBeNull();
    expect((await listCaptureTokens(db.pool))[0]!.revokedAt).not.toBeNull();
    const actions = (await listAudit(db.pool)).map((a) => a.action);
    expect(actions).toEqual(expect.arrayContaining(["tasks.capture_token_created", "tasks.capture_token_revoked"]));
    expect(JSON.stringify(await listAudit(db.pool))).not.toContain(token);
  });
});
