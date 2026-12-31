import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { getAction } from "@/actions/registry";
import { runAction } from "@/actions/run";
import { generateKey, parseKeyring } from "@/lib/crypto/field-encryption";
import { addDays, localDate, localTime } from "@/lib/time";
import { createLocalEvent, getCalendarEvent } from "@/domains/calendar/events";
import { threadMeeting } from "@/domains/engagements/meetings";
import { receiveThreads } from "@/domains/messages/bridge";
import { relayBatchInput } from "@/domains/messages/threads";
import { createTestDatabase, type TestDatabase } from "../support/database";

/** « SYLAS propose » un rendez-vous lu dans une conversation (31/12/2026), contre une vraie base. Données fictives. */
let db: TestDatabase;
const keys = parseKeyring(`test:${generateKey()}`);
const options = { keyring: () => keys };
const owner = { kind: "owner" } as const;
// Le message est écrit dix minutes plus tôt : « demain » se lit depuis ce moment-là.
const written = new Date(Date.now() - 10 * 60_000);
const tomorrow = addDays(localDate(written), 1);
let calendarId = "";
let n = 0;

async function say(chat: string, text: string): Promise<string> {
  n += 1;
  await receiveThreads(
    db.pool,
    keys,
    relayBatchInput.parse({
      version: 2,
      platform: "WhatsApp",
      account: "f",
      backfill: false,
      chats: [{ id: chat, type: "single", title: "Marie Démo" }],
      items: [
        {
          chat,
          id: `m${n}`,
          outgoing: false,
          sender: "Marie Démo",
          timestamp: written.toISOString(),
          sortKey: String(1_000_000 + n),
          text,
          kind: "text",
          media: [],
        },
      ],
    }),
    "owner",
  );
  return (await db.pool.query<{ id: string }>("SELECT id FROM message_threads ORDER BY created_at DESC LIMIT 1")).rows[0]!.id;
}
const answer = (threadId: string, key: string, choice: "add" | "ignore") =>
  runAction(db.pool, owner, "engagements.meeting", { threadId, key, answer: choice }, {}, options);
const count = async (sql: string) => (await db.pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM ${sql}`)).rows[0]!.n;

beforeAll(async () => {
  db = await createTestDatabase("messages_rendez_vous");
  await db.pool.query(`INSERT INTO connectors (id, kind, label, enabled, config) VALUES ('cal', 'icloud', 'C', true, '{}')`);
  calendarId = (
    await db.pool.query<{ id: string }>(
      `INSERT INTO calendars (connector_id, remote_url, display_name, writable, sync_enabled) VALUES ('cal', 'https://cal.example.test/f/', 'Fictif', true, true) RETURNING id`,
    )
  ).rows[0]!.id;
});
beforeEach(async () => {
  await db.pool.query(`DELETE FROM message_threads; DELETE FROM calendar_outbox; DELETE FROM calendar_events`);
});
afterAll(async () => {
  await db?.drop();
});

describe("rendez-vous proposé depuis une conversation", () => {
  it("un jour et une heure dans un message : proposé, ajouté une seule fois, puis plus reproposé", async () => {
    const threadId = await say("c1", "Coucou ! Dîner d'anniversaire demain à 19h");
    const { proposal } = await threadMeeting(db.pool, keys, threadId);
    expect(proposal).toMatchObject({ title: "Dîner d'anniversaire", date: tomorrow, time: "19:00" });

    const result = await answer(threadId, proposal!.key, "add");
    expect(result.answer).toBe("added");
    const event = (await getCalendarEvent(db.pool, result.eventId!))!;
    expect([event.title, localDate(event.start), localTime(event.start), localTime(event.end)]).toEqual([
      "Dîner d'anniversaire",
      tomorrow,
      "19:00",
      "20:00",
    ]);
    expect((await threadMeeting(db.pool, keys, threadId)).proposal).toBeNull();
    await expect(answer(threadId, proposal!.key, "add")).rejects.toMatchObject({ code: "CONFLICT" });
    expect(await count("calendar_events")).toBe(1);

    // L'événement dit ce qui s'est passé, jamais le titre ni la date.
    const payloads = (await db.pool.query<{ payload: unknown }>("SELECT payload FROM events WHERE type = 'engagements.changed'")).rows;
    expect(payloads.at(-1)!.payload).toEqual({ what: "rendez-vous", state: "added" });
  });

  it("ignoré : rien dans l'agenda, et la proposition ne revient pas", async () => {
    const threadId = await say("c2", "On se voit demain 18h30 au club");
    const { proposal } = await threadMeeting(db.pool, keys, threadId);
    expect(proposal).toMatchObject({ title: "Au club", time: "18:30" });
    expect((await answer(threadId, proposal!.key, "ignore")).eventId).toBeNull();
    expect((await threadMeeting(db.pool, keys, threadId)).proposal).toBeNull();
    expect(await count("calendar_events")).toBe(0);
  });

  it("déjà à l'agenda à cette heure, conversation privée ou phrase sans heure : aucune proposition", async () => {
    await createLocalEvent(
      db.pool,
      { calendarId, title: "Déjà noté", startDate: tomorrow, startTime: "19:00", durationMinutes: 60 },
      "owner",
    );
    const known = await say("c3", "Dîner demain à 19h");
    expect((await threadMeeting(db.pool, keys, known)).proposal).toBeNull();

    const hidden = await say("c4", "Réunion demain à 10h");
    expect((await threadMeeting(db.pool, keys, hidden)).proposal).not.toBeNull();
    await db.pool.query("UPDATE message_threads SET private_mode = true WHERE id = $1", [hidden]);
    expect((await threadMeeting(db.pool, keys, hidden)).proposal).toBeNull();

    const vague = await say("c5", "On mange ensemble demain ?");
    expect((await threadMeeting(db.pool, keys, vague)).proposal).toBeNull();
  });

  it("une empreinte inconnue est refusée, et l'action est fermée aux agents", async () => {
    const threadId = await say("c6", "Réunion demain à 10h");
    await expect(answer(threadId, "0".repeat(64), "add")).rejects.toMatchObject({ code: "CONFLICT" });
    expect(await count("calendar_events")).toBe(0);
    expect(getAction("engagements.meeting").agents).toBe("forbidden");
  });
});
