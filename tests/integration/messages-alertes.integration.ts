import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { generateKey, parseKeyring } from "@/lib/crypto/field-encryption";
import { listNotifications, markRead, type Notification } from "@/lib/notifications/notifications";
import { pushNotificationIfNeeded, savePushSubscription, type PushSender } from "@/lib/notifications/push";
import { localTime } from "@/lib/time";
import {
  addQuietPeriod,
  alertSettings,
  listQuietPeriods,
  previewAlert,
  quietNow,
  removeQuietPeriod,
  saveAlertSettings,
  saveGestures,
  setAlertRule,
  threadPushPayload,
} from "@/domains/messages/alerts";
import { receiveThreads } from "@/domains/messages/bridge";
import { messagesDiagnostic } from "@/domains/messages/diagnostic";
import { fromThread, inView, navCounts } from "@/domains/messages/inbox";
import { setThreadFlag, setThreadRead } from "@/domains/messages/reading";
import { listThreads, relayBatchInput, setThreadPrivate } from "@/domains/messages/threads";
import { createPerson } from "@/domains/crm/people";
import { createTestDatabase, type TestDatabase } from "../support/database";

/**
 * Communication V7, étape 09E (MSG9), vraie base et relève fictive : alertes selon les règles, contenu lu à l'envoi
 * et jamais enregistré, tranquillité sans rattrapage, archivage, état des plateformes. Aucun message réel.
 */
let db: TestDatabase;
const keyring = parseKeyring(`test:${generateKey()}`);
const owner = "owner" as const;
let counter = 0;

const receive = (
  chat: string,
  options: { minutesAgo?: number; outgoing?: boolean; backfill?: boolean; platform?: "WhatsApp" | "Messenger" } = {},
) => {
  counter += 1;
  return receiveThreads(
    db.pool,
    keyring,
    relayBatchInput.parse({
      version: 2,
      platform: options.platform ?? "WhatsApp",
      account: `compte-${options.platform ?? "WhatsApp"}`,
      backfill: options.backfill ?? false,
      chats: [{ id: chat, type: "single", title: `${chat} Fictif` }],
      items: [
        {
          chat,
          id: `m${counter}`,
          outgoing: options.outgoing ?? false,
          sender: options.outgoing ? "Alex" : `${chat} Fictif`,
          timestamp: new Date(Date.now() - (options.minutesAgo ?? 0) * 60_000).toISOString(),
          sortKey: String(1000 + counter),
          text: `Secret fictif ${counter}`,
        },
      ],
    }),
    owner,
  );
};
const thread = async (chat: string) => (await listThreads(db.pool, keyring)).threads.find((t) => t.title === `${chat} Fictif`)!;
const waiting = () => listNotifications(db.pool, { unreadOnly: true });
const all = { defaultMode: "notify" as const, detailed: true, fields: ["nom", "debut"] as ("nom" | "debut")[], quietInEvents: false };
/** Une période d'une heure autour de maintenant, tous les jours. */
const quietAroundNow = () =>
  addQuietPeriod(
    db.pool,
    {
      days: [1, 2, 3, 4, 5, 6, 7],
      startsAt: localTime(new Date(Date.now() - 30 * 60_000)),
      endsAt: localTime(new Date(Date.now() + 30 * 60_000)),
    },
    owner,
  );

const pushed: { title: string; body?: string; href?: string; tag?: string }[] = [];
const sender: PushSender = async (_, payload) => void pushed.push(JSON.parse(payload));
const push = (n: Notification) => pushNotificationIfNeeded(db.pool, n.id, sender, (d, x) => threadPushPayload(d, keyring, x));

beforeAll(async () => {
  db = await createTestDatabase("messages_alertes");
  await savePushSubscription(db.pool, { endpoint: "https://push.example.test/1", keys: { p256dh: "x", auth: "y" } }, {});
});
afterAll(() => db?.drop());
beforeEach(async () => {
  pushed.length = 0;
  await markRead(db.pool, "all");
  await db.pool.query("DELETE FROM message_alert_rules");
  await db.pool.query("DELETE FROM message_quiet_periods");
  await saveAlertSettings(db.pool, { ...all, detailed: false }, owner);
});

describe("alertes selon les règles", () => {
  it("par défaut : une seule alerte groupée et neutre pour plusieurs conversations", async () => {
    await receive("Ana");
    await receive("Bob");
    const list = await waiting();
    expect(list.map((n) => [n.title, n.body, n.href])).toEqual([["Messages", "De nouveaux messages sont arrivés.", "/messages"]]);
  });

  it("une conversation silencieuse n'alerte pas ; une conversation réglée a sa propre alerte, remplacée par la suivante", async () => {
    await setAlertRule(db.pool, { on: { scope: "conversation", target: (await thread("Ana")).id }, mode: "silent" }, owner);
    await receive("Ana");
    expect(await waiting()).toEqual([]);
    const bob = await thread("Bob");
    await setAlertRule(db.pool, { on: { scope: "conversation", target: bob.id }, mode: "notify" }, owner);
    await receive("Bob");
    const first = (await waiting())[0]!;
    await receive("Bob");
    const list = await waiting();
    expect(list.map((n) => n.href)).toEqual([`/messages?fil=${bob.id}`]);
    expect(list[0]!.id).not.toBe(first.id);
    // Lue dans SYLAS : l'alerte n'attend plus.
    await setThreadRead(db.pool, { threadId: bob.id }, owner);
    expect(await waiting()).toEqual([]);
  });

  it("ni un rattrapage, ni une réponse d'Alex ; un réveil du Mac ne donne qu'une alerte groupée", async () => {
    await saveAlertSettings(db.pool, all, owner);
    await receive("Ana", { backfill: true });
    await receive("Ana", { outgoing: true });
    expect(await waiting()).toEqual([]);
    await receive("Ana", { minutesAgo: 300 });
    await receive("Bob", { minutesAgo: 200 });
    expect((await waiting()).map((n) => n.href)).toEqual(["/messages"]);
  });

  it("un projet inconnu, une catégorie ou un contact absent ne prend pas de règle ; « default » la retire", async () => {
    await expect(setAlertRule(db.pool, { on: { scope: "projet", target: "famille" }, mode: "silent" }, owner)).rejects.toThrow(
      /n'existe pas/,
    );
    const lou = (await createPerson(db.pool, { givenName: "Lou", familyName: "Alerte", inICloud: false }, owner)).id;
    await setAlertRule(db.pool, { on: { scope: "contact", target: lou }, mode: "silent" }, owner);
    await setAlertRule(db.pool, { on: { scope: "contact", target: lou }, mode: "default" }, owner);
    expect((await db.pool.query("SELECT 1 FROM message_alert_rules")).rowCount).toBe(0);
  });
});

describe("contenu", () => {
  it("le détail part sur l'appareil, jamais dans le journal ; le mode privé le retire même après coup", async () => {
    await saveAlertSettings(db.pool, all, owner);
    await receive("Ana");
    const [n] = await waiting();
    expect(await push(n!)).toBe(true);
    expect(pushed[0]).toMatchObject({ title: "Ana Fictif", href: n!.href, tag: `fil-${(await thread("Ana")).id}` });
    expect(pushed[0]!.body).toMatch(/Secret fictif/);
    const stored = JSON.stringify((await db.pool.query("SELECT * FROM notifications")).rows);
    expect(stored).not.toMatch(/Secret|Ana/);

    await receive("Bob");
    const bob = await thread("Bob");
    const alert = (await waiting()).find((x) => x.href?.includes(bob.id))!;
    await setThreadPrivate(db.pool, { id: bob.id, value: true }, owner);
    await push(alert);
    expect(pushed[1]).toMatchObject({ title: "Messages", body: "De nouveaux messages sont arrivés." });
    await receive("Bob");
    expect((await waiting()).filter((x) => x.id !== alert.id && x.href?.includes(bob.id))).toEqual([]);
    await setThreadPrivate(db.pool, { id: bob.id, value: false }, owner);
  });
});

describe("tranquillité", () => {
  it("les messages arrivent, rien ne sonne, et rien n'est annoncé après ; une exception passe", async () => {
    const { id } = await quietAroundNow();
    expect(await quietNow(db.pool)).toMatch(/^de /);
    await receive("Ana");
    expect((await thread("Ana")).unread).toBeGreaterThan(0);
    expect(await waiting()).toEqual([]);
    await setAlertRule(db.pool, { on: { scope: "conversation", target: (await thread("Bob")).id }, mode: "always" }, owner);
    await receive("Bob");
    expect(await waiting()).toHaveLength(1);
    expect(await previewAlert(db.pool, keyring, (await thread("Ana")).id)).toMatchObject({ alert: false, content: null });
    await removeQuietPeriod(db.pool, id, owner);
    expect(await listQuietPeriods(db.pool)).toEqual([]);
    expect(await waiting()).toHaveLength(1);
  });

  it("un événement en cours rend tranquille si Alex l'a choisi ; annulé, il ne compte pas", async () => {
    await db.pool.query(`INSERT INTO connectors (id, kind, label, enabled) VALUES ('cal-fictif', 'icloud-caldav', 'Agenda fictif', true)`);
    const calendar = (
      await db.pool.query<{ id: string }>(
        `INSERT INTO calendars (connector_id, remote_url, display_name) VALUES ('cal-fictif', 'https://cal.example.test/f/', 'Fictif') RETURNING id`,
      )
    ).rows[0]!.id;
    const now = new Date();
    const [start, end] = [new Date(now.getTime() - 600_000), new Date(now.getTime() + 600_000)];
    const event = (
      await db.pool.query<{ id: string }>(
        `INSERT INTO items (kind, title, source) VALUES ('event', 'Titre à ne pas montrer', 'sylas') RETURNING id`,
      )
    ).rows[0]!.id;
    await db.pool.query(
      `INSERT INTO calendar_events (item_id, calendar_id, href, uid, ics, starts_at, ends_at) VALUES ($1, $2, 'h', 'u', 'x', $3, $4)`,
      [event, calendar, start, end],
    );
    await db.pool.query(`INSERT INTO calendar_occurrences (event_item_id, starts_at, ends_at, all_day) VALUES ($1, $2, $3, false)`, [
      event,
      start,
      end,
    ]);
    expect(await quietNow(db.pool, now)).toBeNull();
    await saveAlertSettings(db.pool, { ...all, detailed: false, quietInEvents: true }, owner);
    expect(await quietNow(db.pool, now)).toBe("un événement de l'agenda est en cours");
    await receive("Ana");
    expect(await waiting()).toEqual([]);
    await db.pool.query("UPDATE calendar_events SET status = 'cancelled' WHERE item_id = $1", [event]);
    expect(await quietNow(db.pool, now)).toBeNull();
  });
});

describe("archivage, gestes et état", () => {
  it("archivée : hors des vues et des compteurs, revient au prochain message reçu seulement", async () => {
    const ana = await thread("Ana");
    await setThreadFlag(db.pool, { threadId: ana.id, flag: "archived", value: true }, owner);
    const row = fromThread(await thread("Ana"));
    expect([inView(row, { view: "tous" }), inView(row, { view: "archivees" })]).toEqual([false, true]);
    expect(navCounts([row]).platforms.WhatsApp).toBe(0);
    await receive("Ana", { outgoing: true });
    await receive("Ana", { backfill: true });
    expect((await thread("Ana")).archived).toBe(true);
    await receive("Ana");
    expect((await thread("Ana")).archived).toBe(false);
  });

  it("les gestes se règlent sans toucher aux alertes", async () => {
    await saveGestures(
      db.pool,
      { swipeLeft: "lu", swipeRight: "aucun", bubbleSwipe: false, longPress: true, doubleTap: "repondre", pullRefresh: false },
      owner,
    );
    expect(await alertSettings(db.pool)).toMatchObject({ defaultMode: "notify", gestures: { swipeLeft: "lu", doubleTap: "repondre" } });
  });

  it("une ligne par compte, sans identifiant ni nom", async () => {
    await receive("Zoe", { platform: "Messenger" });
    const rows = await messagesDiagnostic(db.pool);
    expect(rows.map((r) => [r.platform, r.account, r.state])).toEqual([
      ["WhatsApp", null, "Jamais relevé"],
      ["Messenger", null, "Jamais relevé"],
    ]);
    expect(JSON.stringify(rows)).not.toMatch(/compte-|Fictif|Secret/);
  });
});
