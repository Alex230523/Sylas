import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runAction } from "@/actions/run";
import { saveConnector } from "@/connectors/store";
import { generateKey, parseKeyring } from "@/lib/crypto/field-encryption";
import { withTransaction } from "@/lib/db";
import { listMails, mailsDueOn } from "@/domains/mail/inbox";
import { createTask } from "@/domains/tasks/tasks";
import { linkItems } from "@/lib/items/links";
import { applyRemoteMessage } from "@/domains/mail/mailbox";
import type { NormalizedMessage } from "@/domains/mail/message";
import { senderContextFor } from "@/domains/mail/senders";
import { triagePending } from "@/domains/mail/triage";
import { setApiKey } from "@/ai/settings";
import { createTestDatabase, type TestDatabase } from "../support/database";
import { FakeAnthropic, reply } from "../support/fake-anthropic";

/**
 * Demandes d'Alex du 17/12 contre une vraie base : les mails des personnes du
 * carnet passent en tête de « À traiter », et un expéditeur (adresse ou
 * domaine) relié à une casquette y range ses mails, déjà là ou à venir.
 */
let db: TestDatabase;
let ai: FakeAnthropic | undefined;
const keyring = parseKeyring(`k1:${generateKey()}`);
const owner = { kind: "owner" } as const;
const ctx = {
  connectorId: "gmail-test",
  contextId: "perso",
  actor: "connector:gmail-test" as const,
  triageEnabled: false,
  triageFrom: new Date(),
};

function message(providerId: string, address: string, hoursAgo: number): NormalizedMessage {
  const at = new Date(Date.now() - hoursAgo * 3_600_000);
  return {
    providerId,
    threadId: providerId,
    messageIdHeader: `<${providerId}@example.test>`,
    inReplyTo: null,
    references: null,
    folder: "inbox",
    labels: ["INBOX"],
    from: { name: null, address },
    to: [{ name: "Alex", address: "alex@example.test" }],
    cc: [],
    replyTo: [],
    subject: `Message ${providerId}`,
    snippet: "",
    bodyText: null,
    bodyHtml: null,
    receivedAt: at,
    sentAt: at,
    isRead: false,
    isStarred: false,
    attachments: [],
    listUnsubscribe: null,
    listId: null,
    isBulk: false,
    sizeBytes: 1024,
  };
}

async function receive(...messages: NormalizedMessage[]) {
  await withTransaction(db.pool, async (client) => {
    for (const m of messages) await applyRemoteMessage(client, ctx, m);
  });
}

async function contextOf(providerId: string): Promise<string | null> {
  const row = await db.pool.query<{ context_id: string | null }>(
    `SELECT i.context_id FROM mail_messages m JOIN items i ON i.id = m.item_id WHERE m.provider_id = $1`,
    [providerId],
  );
  return row.rows[0]!.context_id;
}

beforeAll(async () => {
  db = await createTestDatabase("mail_senders");
  await withTransaction(db.pool, (client) =>
    saveConnector(client, keyring, {
      id: "gmail-test",
      kind: "gmail",
      label: "Gmail perso",
      contextId: "perso",
      config: { provider: "google", address: "alex@example.test", archiveSinceMonths: 24, triage: false },
    }),
  );
});
afterAll(async () => {
  await ai?.stop();
  await db?.drop();
});

describe("mails des personnes du carnet", () => {
  it("passent en tête de « À traiter » et sont marqués", async () => {
    await receive(message("inconnu", "pub@boutique.example.test", 1), message("connu", "lea@example.test", 5));
    await db.pool.query(`UPDATE mail_triage SET status = 'done', type = 'action', urgency = 3, method = 'rules', needs_reply = true`);
    await runAction(db.pool, owner, "crm.person.create", {
      givenName: "Léa",
      emails: [{ label: "perso", value: "Lea@example.test" }],
      inICloud: false,
    });
    const todo = await listMails(db.pool, { view: "a-traiter", limit: 10 });
    expect(todo.map((m) => [m.subject, m.knownSender])).toEqual([
      ["Message connu", true],
      ["Message inconnu", false],
    ]);
  });
});

describe("expéditeur relié à une casquette", () => {
  it("range les mails déjà là, puis ceux qui arrivent ; l'adresse passe devant son domaine", async () => {
    await receive(message("club-1", "camille@club.example.test", 3), message("club-2", "tresorier@club.example.test", 2));
    const linked = await runAction(db.pool, owner, "mail.sender_context.set", { sender: "@Club.example.test", contextId: "tigerstorm" });
    expect(linked).toMatchObject({ sender: "@club.example.test", updated: 2 });
    expect(await contextOf("club-1")).toBe("tigerstorm");

    await runAction(db.pool, owner, "mail.sender_context.set", { sender: "tresorier@club.example.test", contextId: "pret" });
    expect(await senderContextFor(db.pool, "Tresorier@club.example.test")).toBe("pret");
    expect(await senderContextFor(db.pool, "autre@club.example.test")).toBe("tigerstorm");
    expect(await contextOf("club-2")).toBe("pret");

    await receive(message("club-3", "president@club.example.test", 0));
    expect(await contextOf("club-3")).toBe("tigerstorm");
    const events = await db.pool.query<{ payload: object }>(
      `SELECT payload FROM events WHERE type = 'mail.sender_context_changed' ORDER BY id`,
    );
    expect(events.rows.map((r) => r.payload)).toEqual([
      { change: "linked", scope: "domain", mails: 2 },
      { change: "linked", scope: "address", mails: 1 },
    ]);
  });

  it("refuse ce qui n'est ni une adresse ni un domaine, et délie sans rien défaire", async () => {
    await expect(runAction(db.pool, owner, "mail.sender_context.set", { sender: "club", contextId: "tigerstorm" })).rejects.toMatchObject({
      name: "ZodError",
    });
    await runAction(db.pool, owner, "mail.sender_context.remove", { sender: "@club.example.test" });
    expect(await senderContextFor(db.pool, "autre@club.example.test")).toBeNull();
    expect(await contextOf("club-1")).toBe("tigerstorm");
  });
});

describe("attribution d'un nouveau mail trié par l'IA (plan unique 06)", () => {
  it("adresse reliée, puis domaine relié, puis proposition de l'IA", async () => {
    ai = await new FakeAnthropic().start();
    await setApiKey(db.pool, keyring, ai.apiKey, "owner");
    // L'IA propose toujours « perso » : seule une casquette d'expéditeur doit pouvoir l'emporter.
    ai.fallback = () =>
      reply.json({
        type: "info",
        urgency: 2,
        context: "perso",
        summary: "Message",
        dueOn: "",
        dueReason: "",
        needsReply: false,
        parcel: null,
        appRequest: null,
      });
    await withTransaction(db.pool, async (client) => {
      const triaged = { ...ctx, triageEnabled: true, triageFrom: new Date(Date.now() - 86_400_000) };
      await applyRemoteMessage(client, triaged, message("ia-adresse", "tresorier@club.example.test", 0));
      await applyRemoteMessage(client, triaged, message("ia-domaine", "secretaire@club.example.test", 0));
      await applyRemoteMessage(client, triaged, message("ia-seule", "voisin@ailleurs.example.test", 0));
    });
    await runAction(db.pool, owner, "mail.sender_context.set", { sender: "@club.example.test", contextId: "tigerstorm" });
    await runAction(db.pool, owner, "mail.sender_context.set", { sender: "tresorier@club.example.test", contextId: "pret" });
    const run = await triagePending(db.pool, { keyring, env: { SYLAS_ANTHROPIC_BASE_URL: ai.url } });
    expect(run.failed).toBe(0);
    expect(await contextOf("ia-adresse")).toBe("pret");
    expect(await contextOf("ia-domaine")).toBe("tigerstorm");
    expect(await contextOf("ia-seule")).toBe("perso");
  });
});

describe("fil de la journée : mails à échéance (plan unique 10)", () => {
  it("rend les mails dus ce jour-là, sauf ceux qu'une tâche reprend déjà", async () => {
    await receive(message("echeance-seule", "federation@example.test", 1), message("echeance-tache", "ligue@example.test", 1));
    const day = "2026-12-18";
    await db.pool.query(
      `UPDATE mail_triage t SET status = 'done', type = 'action', urgency = 3, method = 'rules', needs_reply = false, due_on = $1
         FROM mail_messages m WHERE m.item_id = t.item_id AND m.provider_id IN ('echeance-seule', 'echeance-tache')`,
      [day],
    );
    const ids = Object.fromEntries(
      (await db.pool.query<{ provider_id: string; item_id: string }>(`SELECT provider_id, item_id FROM mail_messages`)).rows.map((r) => [
        r.provider_id,
        r.item_id,
      ]),
    );
    const before = (await mailsDueOn(db.pool, day)).map((m) => m.itemId).sort();
    expect(before).toEqual([ids["echeance-seule"], ids["echeance-tache"]].sort());
    const task = await createTask(db.pool, { title: "Renvoyer la feuille (essai)", dueOn: day }, "owner");
    await linkItems(db.pool, { fromItemId: task.id, toItemId: ids["echeance-tache"]!, relation: "created_from" }, "owner");
    expect((await mailsDueOn(db.pool, day)).map((m) => m.itemId)).toEqual([ids["echeance-seule"]]);
    expect(await mailsDueOn(db.pool, "2026-12-19")).toEqual([]);
  });
});
