import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { listEvents } from "@/lib/events/events";
import { pushesHeld } from "@/lib/focus";
import { createItem } from "@/lib/items/items";
import { markRead, notify } from "@/lib/notifications/notifications";
import { pushNotificationIfNeeded, releaseHeldPushes, savePushSubscription, type PushSender } from "@/lib/notifications/push";
import {
  changeFocusSession,
  endFocusSession,
  focusDigest,
  focusRemaining,
  openFocusSession,
  startFocusSession,
} from "@/domains/tasks/focus";
import { createTask, getTask } from "@/domains/tasks/tasks";
import { createTestDatabase, type TestDatabase } from "../support/database";

/**
 * Séances de concentration (plan unique 24) contre PostgreSQL : échéance absolue, pause, reprise,
 * « + 10 min », zéro sans validation, fin explicite unique, notifications retenues puis annoncées
 * d'un seul message, et ce qui est arrivé pendant la séance distinct du total. Contenu FICTIF.
 */
let db: TestDatabase;

beforeAll(async () => {
  db = await createTestDatabase("concentration");
});

afterAll(async () => {
  await db?.drop();
});

/** Recule l'horloge d'une séance : comme si `seconds` s'étaient écoulées (veille, onglet caché…). */
async function elapse(id: string, seconds: number) {
  await db.pool.query(
    `UPDATE focus_sessions SET started_at = started_at - make_interval(secs => $2),
       ends_at = ends_at - make_interval(secs => $2), paused_at = paused_at - make_interval(secs => $2) WHERE id = $1`,
    [id, seconds],
  );
}

describe("séances de concentration", () => {
  it("lit le temps depuis l'échéance : 10 minutes passées en veille se retrouvent", async () => {
    const task = await createTask(db.pool, { title: "Relire l'annexe fictive", status: "todo" }, "owner");
    const session = await startFocusSession(db.pool, { taskId: task.id, minutes: 25 }, "owner");
    expect(focusRemaining(session)).toBeGreaterThan(25 * 60 - 3);
    await elapse(session.id, 600);
    const open = (await openFocusSession(db.pool))!;
    expect(focusRemaining(open)).toBeLessThanOrEqual(15 * 60);
    expect(focusRemaining(open)).toBeGreaterThan(15 * 60 - 3);
    const [started] = await listEvents(db.pool, { type: "focus.started", limit: 1 });
    expect(started!.payload).toEqual({ sessionId: session.id, taskId: task.id, minutes: 25 });
    expect(JSON.stringify(started)).not.toContain("annexe");
  });

  it("pause, double pause, reprise, + 10 min : le minuteur ne glisse pas", async () => {
    const open = (await openFocusSession(db.pool))!;
    const paused = await changeFocusSession(db.pool, open.id, { change: "pause" }, "owner");
    expect(paused.endsAt).toBeNull();
    const frozen = paused.remainingSeconds;
    expect(frozen).toBeGreaterThan(15 * 60 - 5);
    await elapse(open.id, 300);
    // Cinq minutes de pause ne coûtent rien, et une deuxième pause ne change rien.
    const again = await changeFocusSession(db.pool, open.id, { change: "pause" }, "owner");
    expect(again.remainingSeconds).toBe(frozen);
    const extended = await changeFocusSession(db.pool, open.id, { change: "extend" }, "owner");
    expect(extended).toMatchObject({ remainingSeconds: frozen + 600, plannedSeconds: 35 * 60, endsAt: null });
    const resumed = await changeFocusSession(db.pool, open.id, { change: "resume" }, "owner");
    expect(focusRemaining(resumed)).toBeGreaterThan(frozen + 600 - 3);
    // Reprendre une séance qui tourne ne la décale pas.
    const twice = await changeFocusSession(db.pool, open.id, { change: "resume" }, "owner");
    expect(twice.endsAt).toBe(resumed.endsAt);
    expect((await listEvents(db.pool, { type: "focus.changed", limit: 10 })).length).toBe(3);
  });

  it("à zéro, rien n'est coché ni clos ; « + 10 min » repart de maintenant", async () => {
    const open = (await openFocusSession(db.pool))!;
    await elapse(open.id, 3600);
    const late = (await openFocusSession(db.pool))!;
    expect(focusRemaining(late)).toBe(0);
    expect(late.endedAt).toBeNull();
    expect((await getTask(db.pool, open.taskId!))!.status).toBe("todo");
    const more = await changeFocusSession(db.pool, open.id, { change: "extend" }, "owner");
    expect(focusRemaining(more)).toBeGreaterThan(600 - 3);
    expect(focusRemaining(more)).toBeLessThanOrEqual(600);
  });

  it("« Terminé » coche la tâche une seule fois, même en deux clics simultanés", async () => {
    const open = (await openFocusSession(db.pool))!;
    const [a, b] = await Promise.all([
      endFocusSession(db.pool, open.id, { outcome: "done" }, "owner"),
      endFocusSession(db.pool, open.id, { outcome: "done" }, "owner"),
    ]);
    expect([a.already, b.already].sort()).toEqual([false, true]);
    expect((await getTask(db.pool, open.taskId!))!.status).toBe("done");
    expect(await listEvents(db.pool, { type: "focus.ended", limit: 10 })).toHaveLength(1);
    expect(await listEvents(db.pool, { type: "task.completed", limit: 10 })).toHaveLength(1);
    // Finie : plus de pause possible, et plus de séance ouverte.
    await expect(changeFocusSession(db.pool, open.id, { change: "pause" }, "owner")).rejects.toThrow(/déjà finie/);
    expect(await openFocusSession(db.pool)).toBeNull();
  });

  it("« Arrêter » clôt sans cocher ; commencer ailleurs remplace la séance ouverte", async () => {
    const task = await createTask(db.pool, { title: "Préparer le budget fictif", status: "todo" }, "owner");
    const first = await startFocusSession(db.pool, { taskId: task.id, minutes: 15 }, "owner");
    const stopped = await endFocusSession(db.pool, first.id, { outcome: "stopped" }, "owner");
    expect(stopped.session.outcome).toBe("stopped");
    expect((await getTask(db.pool, task.id))!.status).toBe("todo");
    const second = await startFocusSession(db.pool, { taskId: task.id, minutes: 15 }, "owner");
    const third = await startFocusSession(db.pool, { taskId: null, minutes: 50 }, "owner");
    expect((await openFocusSession(db.pool))!.id).toBe(third.id);
    const replaced = await db.pool.query<{ outcome: string }>(`SELECT outcome FROM focus_sessions WHERE id = $1`, [second.id]);
    expect(replaced.rows[0]!.outcome).toBe("replaced");
    await expect(
      db.pool.query(`INSERT INTO focus_sessions (planned_seconds, ends_at) VALUES (600, now() + interval '10 minutes')`),
    ).rejects.toThrow();
    await endFocusSession(db.pool, third.id, { outcome: "stopped" }, "owner");
    await expect(startFocusSession(db.pool, { taskId: "00000000-0000-4000-8000-000000000000", minutes: 25 }, "owner")).rejects.toThrow(
      /introuvable/,
    );
  });
});

describe("notifications pendant une séance", () => {
  const sent: { title: string; body?: string }[] = [];
  const sender: PushSender = async (_subscription, payload) => {
    sent.push(JSON.parse(payload) as { title: string; body?: string });
  };

  it("retient les notifications non critiques, puis les annonce d'un seul message sans leur titre", async () => {
    await savePushSubscription(db.pool, { endpoint: "https://push.example.test/iphone", keys: { p256dh: "p", auth: "a" } }, {});
    await notify(db.pool, { level: "warning", title: "Avant la séance", source: "test" });
    const session = await startFocusSession(db.pool, { taskId: null, minutes: 25 }, "owner");
    expect(await pushesHeld(db.pool)).toBe(true);
    const warning = (await notify(db.pool, { level: "warning", title: "Facture fictive à payer", source: "test" }))!;
    const briefing = (await notify(db.pool, { level: "info", title: "Briefing fictif", source: "test", push: true }))!;
    const critical = (await notify(db.pool, { level: "critical", title: "Sauvegarde ratée", source: "test" }))!;
    expect(await pushNotificationIfNeeded(db.pool, warning.id, sender)).toBe(false);
    expect(await pushNotificationIfNeeded(db.pool, briefing.id, sender)).toBe(false);
    expect(await pushNotificationIfNeeded(db.pool, critical.id, sender)).toBe(true);
    expect(sent.map((s) => s.title)).toEqual(["⚠ Sauvegarde ratée"]);
    // Rien ne part tant que la séance tourne.
    expect(await releaseHeldPushes(db.pool, sender)).toBe(0);

    // Pendant la séance : trois nouvelles, dont deux retenues ; en tout, quatre non lues (celle d'avant comprise).
    const digest = await focusDigest(db.pool, session.startedAt, false);
    expect(digest).toEqual({ newMails: 0, newNotifications: 3, heldNotifications: 2, unreadNotifications: 4 });

    await markRead(db.pool, [briefing.id]);
    await endFocusSession(db.pool, session.id, { outcome: "stopped" }, "owner");
    expect(await pushesHeld(db.pool)).toBe(false);
    expect(await releaseHeldPushes(db.pool, sender)).toBe(1);
    expect(sent.at(-1)).toMatchObject({ title: "Pendant ta concentration", body: "Une notification t'attend dans SYLAS." });
    expect(JSON.stringify(sent.at(-1))).not.toContain("Facture");
    // Une seule fois.
    expect(await releaseHeldPushes(db.pool, sender)).toBe(0);
    expect(sent).toHaveLength(2);
  });

  it("une séance oubliée (fin prévue il y a plus d'un quart d'heure) ne retient plus rien", async () => {
    const session = await startFocusSession(db.pool, { taskId: null, minutes: 15 }, "owner");
    await elapse(session.id, 31 * 60);
    expect(await pushesHeld(db.pool)).toBe(false);
    const late = (await notify(db.pool, { level: "warning", title: "Plus tard", source: "test" }))!;
    expect(await pushNotificationIfNeeded(db.pool, late.id, sender)).toBe(true);
    // Une pause de plus d'une demi-heure non plus.
    await changeFocusSession(db.pool, session.id, { change: "pause" }, "owner");
    expect(await pushesHeld(db.pool)).toBe(true);
    await db.pool.query(`UPDATE focus_sessions SET paused_at = now() - interval '31 minutes' WHERE id = $1`, [session.id]);
    expect(await pushesHeld(db.pool)).toBe(false);
    await endFocusSession(db.pool, session.id, { outcome: "stopped" }, "owner");
  });

  it("distingue les mails reçus pendant la séance du total à traiter", async () => {
    await db.pool.query(
      `INSERT INTO connectors (id, kind, label, enabled, config) VALUES ('mail-24', 'gmail', 'Gmail 24', true, '{"address":"alex@example.test","provider":"google"}')`,
    );
    const mail = async (key: string, receivedAgo: string) => {
      const item = await createItem(
        db.pool,
        { kind: "mail", title: `Mail fictif ${key}`, source: "mail-24", externalId: key },
        "connector:mail-24",
      );
      await db.pool.query(
        `INSERT INTO mail_messages (item_id, connector_id, provider_id, thread_id, folder, from_name, from_address, subject, received_at)
         VALUES ($1, 'mail-24', $2, $2, 'inbox', 'Camille Exemple', 'camille@example.test', $3, now() - $4::interval)`,
        [item.id, key, `Mail fictif ${key}`, receivedAgo],
      );
    };
    await mail("ancien", "2 hours");
    const session = await startFocusSession(db.pool, { taskId: null, minutes: 25 }, "owner");
    await mail("pendant-1", "0 seconds");
    await mail("pendant-2", "0 seconds");
    expect((await focusDigest(db.pool, session.startedAt, true)).newMails).toBe(2);
    expect((await focusDigest(db.pool, null, true)).newMails).toBe(0);
    await endFocusSession(db.pool, session.id, { outcome: "stopped" }, "owner");
  });
});
