import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { acceptProposal, createProposal, listProposals } from "@/domains/assistant/proposals";
import {
  archiveFlowBlock,
  assignTaskToFlow,
  createFlowBlock,
  listFlowTasks,
  planFlowFills,
  removeTaskFromFlow,
  updateFlowBlock,
} from "@/domains/calendar/flow";
import { createTask, getTask, listUnscheduledTasks } from "@/domains/tasks/tasks";
import { listEvents } from "@/lib/events/events";
import { addDays, localDate, weekdayOf } from "@/lib/time";
import { createTestDatabase, type TestDatabase } from "../support/database";

/** Périodes de flow sur une vraie base : création, tâches rangées, propositions de SYLAS. Données fictives. */
let db: TestDatabase;
const today = localDate();
const iso = (date: string) => weekdayOf(date) + 1;

beforeAll(async () => {
  db = await createTestDatabase("flow");
});
afterAll(async () => {
  await db?.drop();
});

describe("périodes de flow", () => {
  it("range une tâche le bon jour, refuse un jour sans période, et la sort sans toucher à son jour", async () => {
    const block = await createFlowBlock(
      db.pool,
      { label: "Écriture", weekdays: [iso(today)], startTime: "09:00", endTime: "11:00" },
      "owner",
    );
    expect(block).toMatchObject({ label: "Écriture", weekdays: [iso(today)], startTime: "09:00", endTime: "11:00", autoFill: true });
    const task = await createTask(db.pool, { title: "Rédiger le rapport fictif", estimateMinutes: 45 }, "owner");

    await expect(assignTaskToFlow(db.pool, { taskId: task.id, blockId: block.id, date: addDays(today, 1) }, "owner")).rejects.toThrow(
      /n'a pas lieu ce jour-là/,
    );
    await assignTaskToFlow(db.pool, { taskId: task.id, blockId: block.id, date: today }, "owner");
    expect((await getTask(db.pool, task.id, today))!.plannedOn).toBe(today);
    expect((await listFlowTasks(db.pool, today, today)).map((t) => t.title)).toEqual(["Rédiger le rapport fictif"]);
    // Rangée, elle n'est plus dans le carnet.
    expect((await listUnscheduledTasks(db.pool, today)).some((t) => t.id === task.id)).toBe(false);

    await removeTaskFromFlow(db.pool, task.id, "owner");
    expect(await listFlowTasks(db.pool, today, today)).toEqual([]);
    expect((await getTask(db.pool, task.id, today))!.plannedOn).toBe(today);
    const events = await listEvents(db.pool, { type: "flow.task_assigned" });
    expect(events[0]!.payload).toEqual({});
  });

  it("changer les jours renvoie au carnet les tâches d'un jour retiré ; retirer la période aussi", async () => {
    const tomorrow = addDays(today, 1);
    const block = await createFlowBlock(
      db.pool,
      { label: "Admin", weekdays: [iso(tomorrow)], startTime: "14:00", endTime: "15:00" },
      "owner",
    );
    const task = await createTask(db.pool, { title: "Classer les factures fictives" }, "owner");
    await assignTaskToFlow(db.pool, { taskId: task.id, blockId: block.id, date: tomorrow }, "owner");
    await updateFlowBlock(db.pool, block.id, { weekdays: [iso(addDays(today, 2))] }, "owner");
    expect((await listFlowTasks(db.pool, tomorrow, tomorrow)).length).toBe(0);
    await expect(updateFlowBlock(db.pool, block.id, { endTime: "13:00" }, "owner")).rejects.toThrow(/après le début/);
    await archiveFlowBlock(db.pool, block.id, "owner");
    await expect(archiveFlowBlock(db.pool, block.id, "owner")).rejects.toThrow(/introuvable/);
  });

  it("propose de remplir une période, une seule fois, et range les tâches à la validation", async () => {
    await db.pool.query(`UPDATE flow_blocks SET archived_at = now() WHERE archived_at IS NULL`);
    const block = await createFlowBlock(
      db.pool,
      { label: "Projets", weekdays: [1, 2, 3, 4, 5, 6, 7], startTime: "08:00", endTime: "10:00" },
      "owner",
    );
    const urgent = await createTask(db.pool, { title: "Relancer le fournisseur fictif", importance: 4, estimateMinutes: 30 }, "owner");

    const fills = await planFlowFills(db.pool, today, 1);
    expect(fills).toHaveLength(1);
    expect(fills[0]).toMatchObject({ blockId: block.id, date: today });
    expect(fills[0]!.taskIds[0]).toBe(urgent.id);
    const proposal = await createProposal(
      db.pool,
      { kind: "fill_flow", payload: { blockId: block.id, date: today, taskIds: fills[0]!.taskIds }, source: "automation" },
      "system",
    );
    expect(proposal.summary).toMatch(/^Ranger dans « Projets » le .* à 08 h 00/);
    // Une proposition en attente : pas de seconde.
    expect(await planFlowFills(db.pool, today, 1)).toEqual([]);

    await acceptProposal(db.pool, proposal.id, "owner");
    const placed = await listFlowTasks(db.pool, today, today);
    expect(placed.map((t) => t.id)).toEqual(expect.arrayContaining(fills[0]!.taskIds));
    expect((await listProposals(db.pool, { status: "accepted" })).some((p) => p.id === proposal.id)).toBe(true);
  });
});
