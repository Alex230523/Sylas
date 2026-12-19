import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runAction } from "@/actions/run";
import { generateKey, parseKeyring } from "@/lib/crypto/field-encryption";
import { listAudit } from "@/lib/audit/audit";
import { listEvents } from "@/lib/events/events";
import { createLogger } from "@/lib/logger";
import { slackConnector } from "@/connectors/slack";
import { connectSlack, SLACK_CONNECTOR_ID } from "@/connectors/slack-accounts";
import { runConnectorSync } from "@/connectors/runner";
import { getConnector } from "@/connectors/store";
import { listSlackWaiting } from "@/domains/mail/slack";
import { getTask } from "@/domains/tasks/tasks";
import { createTestDatabase, type TestDatabase } from "../support/database";
import { FAKE_SLACK_TOKEN, FakeSlack } from "../support/fake-slack";

/**
 * Slack (lot 20) contre une fausse API : branchement (jeton essayé, chiffré,
 * jamais au journal), relevé de ce qui attend Alex (messages privés, mentions
 * sans réponse), « Ignorer », tâche d'un clic, réponse faite dans Slack.
 */
let db: TestDatabase;
let slack: FakeSlack;
const keyring = parseKeyring(`test:${generateKey()}`);
const logger = createLogger("error", {}, () => {});

async function sync() {
  return runConnectorSync(db.pool, keyring, (await getConnector(db.pool, SLACK_CONNECTOR_ID))!, slackConnector(), logger, "manual");
}

beforeAll(async () => {
  db = await createTestDatabase("slack");
  slack = await new FakeSlack().start();
});

afterAll(async () => {
  await slack?.stop();
  await db?.drop();
});

describe("Slack", () => {
  it("essaie le jeton avant de le garder, et ne le note nulle part en clair", async () => {
    await expect(connectSlack(db.pool, keyring, { token: "xoxp-faux-0000" }, "owner", {}, { apiUrl: slack.url })).rejects.toMatchObject({
      code: "INVALID_INPUT",
    });
    await expect(connectSlack(db.pool, keyring, { token: "xoxb-robot-0000" }, "owner", {}, { apiUrl: slack.url })).rejects.toThrow();
    expect(await connectSlack(db.pool, keyring, { token: FAKE_SLACK_TOKEN }, "owner", {}, { apiUrl: slack.url })).toEqual({
      team: "Espace d'essai",
    });
    const row = (await getConnector(db.pool, SLACK_CONNECTOR_ID))!;
    expect(row).toMatchObject({ kind: "slack", enabled: true, label: "Slack (Espace d'essai)" });
    const raw = (await db.pool.query<{ s: string }>(`SELECT secrets_encrypted AS s FROM connectors WHERE id = 'slack'`)).rows[0]!.s;
    expect(raw).not.toContain(FAKE_SLACK_TOKEN);
    expect(JSON.stringify(await listAudit(db.pool, { limit: 10 }))).not.toContain(FAKE_SLACK_TOKEN);
  });

  it("relève les messages privés sans réponse et les mentions oubliées, pas le reste", async () => {
    expect(await sync()).toMatchObject({ status: "ok" });
    const waiting = await listSlackWaiting(db.pool);
    expect(waiting.map((w) => [w.id.split(":").slice(0, 2).join(":"), w.author, w.place, w.messages])).toEqual([
      ["dm:D0LEA", "Léa Témoin", "Léa Témoin", 2],
      ["mention:C0GEN", "Léa Témoin", "#general", 1],
    ]);
    // Liens simplifiés, mention lisible, lien vers le message dans Slack.
    expect(waiting[0]!.excerpt).toBe("Tu viens samedi au match ? le programme");
    expect(waiting[1]!.excerpt).toBe("@quelqu'un tu peux relire le budget ?");
    expect(waiting[0]!.permalink).toMatch(/^https:\/\/espace-essai\.slack\.example\.test\/archives\/D0LEA\/p\d+$/);
    // Lecture seule : aucune méthode d'écriture appelée.
    expect(slack.calls.filter((c) => /^(chat|reactions|conversations\.(mark|join|open))/.test(c))).toEqual([]);
    const event = (await listEvents(db.pool, { limit: 5 })).find((e) => e.type === "slack.waiting_synced")!;
    expect(event.payload).toEqual({ waiting: 2, answered: 0 });
  });

  it("ignore un message jusqu'au suivant, et en fait une tâche avec son lien", async () => {
    const links = { id: "dm:D0LEA", personId: null, contextId: "tigerstorm", due: "2027-01-15", showIdentity: false, revision: 0 };
    await runAction(db.pool, { kind: "owner" }, "slack.waiting.links", links);
    await expect(runAction(db.pool, { kind: "owner" }, "slack.waiting.links", links)).rejects.toMatchObject({ code: "CONFLICT" });
    expect((await listSlackWaiting(db.pool)).find((w) => w.id === links.id)).toMatchObject({
      contextId: "tigerstorm",
      due: links.due,
      revision: 1,
    });
    await runAction(db.pool, { kind: "owner" }, "slack.waiting.dismiss", { id: "dm:D0LEA" });
    await sync();
    expect((await listSlackWaiting(db.pool)).map((w) => w.id)).not.toContain("dm:D0LEA");
    slack.receive("D0LEA", "U0LEA", "Alors ?");
    await sync();
    const back = (await listSlackWaiting(db.pool)).find((w) => w.id === "dm:D0LEA")!;
    expect(back).toMatchObject({ messages: 3, excerpt: "Alors ?" });

    const { taskId } = await runAction(db.pool, { kind: "owner" }, "slack.waiting.to_task", { id: "dm:D0LEA" });
    const task = (await getTask(db.pool, taskId))!;
    expect(task.title).toBe("Répondre à Léa Témoin (Slack)");
    expect(task.notes).toContain("https://espace-essai.slack.example.test/archives/D0LEA/");
    expect((await listSlackWaiting(db.pool)).find((w) => w.id === "dm:D0LEA")?.taskId).toBe(taskId);
  });

  it("retire ce qui a reçu sa réponse dans Slack", async () => {
    slack.replyFromSlack("D0LEA", "Oui, j'y serai");
    expect(await sync()).toMatchObject({ status: "ok" });
    expect((await listSlackWaiting(db.pool)).map((w) => w.id)).toEqual([expect.stringMatching(/^mention:C0GEN:/)]);
  });

  it("passe « à réautoriser » si Slack refuse le jeton", async () => {
    await db.pool.query(`UPDATE connectors SET config = jsonb_set(config, '{apiUrl}', to_jsonb($1::text)) WHERE id = 'slack'`, [slack.url]);
    const def = slackConnector({
      fetch: async () => new Response(JSON.stringify({ ok: false, error: "token_revoked" }), { status: 200 }),
    });
    const outcome = await runConnectorSync(db.pool, keyring, (await getConnector(db.pool, SLACK_CONNECTOR_ID))!, def, logger, "manual");
    expect(outcome.status).toBe("error");
    expect((await getConnector(db.pool, SLACK_CONNECTOR_ID))!.status).toBe("needs_auth");
  });
});
