import { readFileSync, readdirSync } from "node:fs";
import { afterAll, beforeAll, expect, it } from "vitest";
import { linkItems } from "@/lib/items/links";
import { createItem } from "@/lib/items/items";
import { createTask } from "@/domains/tasks/tasks";
import { listFollowups } from "@/domains/mail/followups";
import { createTestDatabase, type TestDatabase } from "../support/database";

/** Étape 10A : la migration reprend les suivis d'avant (de simples tâches), un seul par fil, et rien d'autre. */
let db: TestDatabase;
beforeAll(async () => {
  db = await createTestDatabase();
});
afterAll(() => db.drop());

it("reprend les tâches « Réponse attendue » en cours, une par fil", async () => {
  await db.pool.query(`INSERT INTO connectors (id, kind, label, enabled, config) VALUES ('mail-r', 'gmail', 'R', true, '{}')`);
  const mail = async (key: string, thread: string | null) => {
    const item = await createItem(db.pool, { kind: "mail", title: key, source: "mail-r", externalId: key }, "connector:mail-r");
    await db.pool.query(
      `INSERT INTO mail_messages (item_id, connector_id, provider_id, thread_id, folder, from_address, from_name, subject, received_at)
       VALUES ($1, 'mail-r', $2, $3, 'inbox', 'Camille@Example.test', 'Camille', $2, now())`,
      [item.id, key, thread],
    );
    return item.id;
  };
  const task = async (title: string, mailId: string, status: "waiting" | "done" = "waiting") => {
    const t = await createTask(db.pool, { title, status }, "owner");
    await linkItems(db.pool, { fromItemId: t.id, toItemId: mailId, relation: "created_from" }, "owner");
    return t.id;
  };
  await task("Réponse attendue : A", await mail("a1", "fil-a"));
  const recent = await task("Réponse attendue : A bis", await mail("a2", "fil-a"));
  const alone = await task("Réponse attendue : B", await mail("b1", null));
  await task("Réponse attendue : C", await mail("c1", "fil-c"), "done");
  await task("Une tâche à la main", await mail("d1", "fil-d"));

  const file = readdirSync("db/migrations").find((f) => f.endsWith("_mails_suivis.sql"))!;
  const sql = readFileSync(`db/migrations/${file}`, "utf8");
  await db.pool.query(sql.slice(sql.indexOf("INSERT INTO mail_followups")));
  const followups = await listFollowups(db.pool);
  expect(followups.map((f) => f.taskId).sort()).toEqual([recent, alone].sort());
  expect(followups[0]!.recipients).toEqual([{ address: "camille@example.test", name: "Camille", state: "waiting", at: null }]);
});
