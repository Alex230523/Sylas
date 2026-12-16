import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runAction } from "@/actions/run";
import { withTransaction } from "@/lib/db";
import { listAudit } from "@/lib/audit/audit";
import { createTestDatabase, type TestDatabase } from "../support/database";

/**
 * La couche d'actions (ADR 0045, lot 15) contre une vraie base : une seule
 * transaction par action, refus inscrits au journal, entrée validée avant
 * tout, jeton de capture limité à sa portée.
 */
let db: TestDatabase;

beforeAll(async () => {
  db = await createTestDatabase("actions");
});

afterAll(async () => {
  await db?.drop();
});

const countTasks = async (title: string) =>
  Number((await db.pool.query<{ n: string }>(`SELECT count(*) AS n FROM items WHERE title = $1`, [title])).rows[0]!.n);

describe("runAction", () => {
  it("exécute l'action d'Alex : écriture, événement et audit", async () => {
    const task = await runAction(db.pool, { kind: "owner" }, "tasks.create", { title: "Renouveler l'assurance (essai)" });
    expect(task.title).toBe("Renouveler l'assurance (essai)");
    const events = await db.pool.query(`SELECT actor FROM events WHERE item_id = $1 AND type = 'item.created'`, [task.id]);
    expect(events.rows).toEqual([{ actor: "owner" }]);
  });

  it("annule tout si l'action échoue en route : la tâche n'existe pas sans son lien", async () => {
    await expect(
      runAction(db.pool, { kind: "owner" }, "tasks.create", {
        title: "Tâche orpheline (essai)",
        link: { itemId: "00000000-0000-4000-8000-000000000001", relation: "prepares" },
      }),
    ).rejects.toBeTruthy();
    expect(await countTasks("Tâche orpheline (essai)")).toBe(0);
  });

  it("s'exécute dans la transaction de l'appelant", async () => {
    await expect(
      withTransaction(db.pool, async (client) => {
        await runAction(client, { kind: "owner" }, "tasks.create", { title: "Dans une transaction (essai)" });
        throw new Error("l'appelant renonce");
      }),
    ).rejects.toThrow("l'appelant renonce");
    expect(await countTasks("Dans une transaction (essai)")).toBe(0);
  });

  it("refuse une entrée invalide sans rien écrire", async () => {
    await expect(runAction(db.pool, { kind: "owner" }, "tasks.create", { title: "" })).rejects.toMatchObject({ name: "ZodError" });
  });

  it("inscrit un refus au journal, sans rien exécuter", async () => {
    const task = await runAction(db.pool, { kind: "owner" }, "tasks.create", { title: "À placer (essai)" });
    await expect(
      runAction(db.pool, { kind: "agent", agentId: "assistant" }, "tasks.plan", {
        id: task.id,
        slot: { date: "2027-01-04", time: "10:00", durationMinutes: 30 },
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(runAction(db.pool, { kind: "member", userId: "proche" }, "tasks.archive", { id: task.id })).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
    const denied = (await listAudit(db.pool, { limit: 20 })).filter((a) => a.action === "action.denied");
    expect(denied.map((a) => [a.actor, a.details])).toEqual(
      expect.arrayContaining([
        ["ai", expect.objectContaining({ action: "tasks.plan", principal: "agent" })],
        ["system", expect.objectContaining({ action: "tasks.archive", principal: "member" })],
      ]),
    );
    const planned = await db.pool.query(`SELECT 1 FROM events WHERE item_id = $1 AND type <> 'item.created'`, [task.id]);
    expect(planned.rowCount).toBe(0);
  });

  it("un jeton de capture ajoute « à trier », jamais autre chose", async () => {
    const capture = { kind: "token", scope: "capture", tokenId: "00000000-0000-4000-8000-000000000002" } as const;
    const task = await runAction(db.pool, capture, "tasks.capture", { text: "Appeler le garage (essai)", via: "shortcut", status: "todo" });
    expect(task.status).toBe("inbox");
    await expect(runAction(db.pool, capture, "tasks.archive", { id: task.id })).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
});
