import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runAction } from "@/actions/run";
import { withTransaction } from "@/lib/db";
import { pairKey, slotKey } from "@/lib/overlaps";
import { syncCalendarList } from "@/domains/calendar/calendars";
import { busyBetween, createLocalEvent } from "@/domains/calendar/events";
import { acceptedOverlaps, dismissedOverlapSuggestions, flexibleEvents } from "@/domains/calendar/overlaps";
import { eventsWithSyncTrouble } from "@/domains/calendar/outbox";
import { createTestDatabase, type TestDatabase } from "../support/database";

/**
 * Chevauchements acceptés (plan unique 15) contre une vraie base : une paire
 * gardée et réactivée, sans titre en base ; la salle reste occupée pour un
 * tiers ; un proche et une IA seule ne décident pas.
 */
let db: TestDatabase;

beforeAll(async () => {
  db = await createTestDatabase("chevauchements");
  await withTransaction(db.pool, async (client) => {
    await client.query(`INSERT INTO connectors (id, kind, label, enabled) VALUES ('essai', 'demo-calendar', 'Agenda d''essai', false)`);
    await syncCalendarList(
      client,
      "essai",
      [{ url: "https://calendrier.example.test/essai/", displayName: "Essai", color: null, ctag: null }],
      {
        writable: true,
        actor: "system",
      },
    );
  });
});

afterAll(async () => {
  await db?.drop();
});

describe("chevauchements acceptés", () => {
  it("garde une paire, la retrouve, puis réactive l'alerte", async () => {
    const day = "2027-01-11";
    const salle = await createLocalEvent(
      db.pool,
      { title: "Salle (essai)", startDate: day, startTime: "18:00", endTime: "19:00" },
      "owner",
    );
    const appel = await createLocalEvent(
      db.pool,
      { title: "Appel garagiste (essai)", startDate: day, startTime: "18:20", endTime: "18:25" },
      "owner",
    );
    await db.pool.query(`UPDATE items SET context_id = 'sport' WHERE id = $1`, [salle.id]);
    const keys = [salle, appel].map((e) => slotKey({ kind: "event", id: e.id, start: e.start, end: e.end }));

    expect(await flexibleEvents(db.pool, [salle.id, appel.id])).toEqual(new Set([salle.id]));
    const pair = await runAction(db.pool, { kind: "owner" }, "calendar.overlap.accept", { first: keys[1], second: keys[0] });
    expect(pair).toBe(pairKey(keys[0]!, keys[1]!));
    // Deux fois la même décision : une seule ligne, un seul événement.
    await runAction(db.pool, { kind: "owner" }, "calendar.overlap.accept", { first: keys[0], second: keys[1] });
    expect(await acceptedOverlaps(db.pool, keys)).toEqual(new Set([pair]));
    const stored = await db.pool.query<{ pair_key: string }>(`SELECT pair_key FROM overlap_acceptances`);
    expect(stored.rows[0]!.pair_key).not.toMatch(/Salle|Appel/);
    // La salle reste occupée pour un tiers.
    const busy = await busyBetween(db.pool, new Date(`${day}T17:22:00Z`), new Date(`${day}T17:40:00Z`));
    expect(busy.timed.map((b) => b.title).sort()).toEqual(["Appel garagiste (essai)", "Salle (essai)"]);

    await runAction(db.pool, { kind: "owner" }, "calendar.overlap.reactivate", { pair });
    expect(await acceptedOverlaps(db.pool, keys)).toEqual(new Set());
    const events = await db.pool.query<{ type: string; payload: unknown }>(
      `SELECT type, payload FROM events WHERE type LIKE 'calendar.overlap_%' ORDER BY id`,
    );
    expect(events.rows).toEqual([
      { type: "calendar.overlap_accepted", payload: {} },
      { type: "calendar.overlap_reactivated", payload: {} },
    ]);
  });

  it("refuse une clé inventée, un proche, et une IA sans validation", async () => {
    const key = `event:${"0".repeat(8)}-0000-4000-8000-000000000001@2027-01-11T17:00:00.000Z/2027-01-11T18:00:00.000Z`;
    const other = `event:${"0".repeat(8)}-0000-4000-8000-000000000002@2027-01-11T17:20:00.000Z/2027-01-11T17:25:00.000Z`;
    await expect(
      runAction(db.pool, { kind: "owner" }, "calendar.overlap.accept", { first: "titre en clair", second: other }),
    ).rejects.toMatchObject({
      name: "ZodError",
    });
    await expect(
      runAction(db.pool, { kind: "member", userId: "proche", spaces: [] }, "calendar.overlap.accept", { first: key, second: other }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(
      runAction(db.pool, { kind: "agent", agentId: "assistant" }, "calendar.overlap.accept", { first: key, second: other }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("ignore une proposition sans accepter le chevauchement (plan unique 16)", async () => {
    const day = "2027-01-12";
    const a = await createLocalEvent(db.pool, { title: "Démo (essai)", startDate: day, startTime: "15:00", endTime: "16:00" }, "owner");
    const b = await createLocalEvent(db.pool, { title: "Appel (essai)", startDate: day, startTime: "15:30", endTime: "16:00" }, "owner");
    const keys = [a, b].map((e) => slotKey({ kind: "event", id: e.id, start: e.start, end: e.end }));
    const pair = await runAction(db.pool, { kind: "agent", agentId: "assistant" }, "calendar.overlap.dismiss_suggestion", {
      first: keys[0],
      second: keys[1],
    });
    await runAction(db.pool, { kind: "owner" }, "calendar.overlap.dismiss_suggestion", { first: keys[1], second: keys[0] });
    expect(await dismissedOverlapSuggestions(db.pool, keys)).toEqual(new Set([pair]));
    // Ignorée n'est pas acceptée : la semaine et l'agenda signalent toujours la paire.
    expect(await acceptedOverlaps(db.pool, keys)).toEqual(new Set());
    const dismissed = await db.pool.query(`SELECT * FROM events WHERE type = 'calendar.overlap_suggestion_dismissed'`);
    expect(dismissed.rows).toHaveLength(1);
    expect(dismissed.rows[0]!.payload).toEqual({});
    await expect(
      runAction(db.pool, { kind: "member", userId: "proche", spaces: [] }, "calendar.overlap.dismiss_suggestion", {
        first: keys[0],
        second: keys[1],
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("repère les envois vers Apple Calendar en échec ou en conflit, que la proposition ne touche pas", async () => {
    const day = "2027-01-13";
    const [ok, failed, conflict] = await Promise.all(
      ["ok", "échec", "conflit"].map((t, i) =>
        createLocalEvent(db.pool, { title: `${t} (essai)`, startDate: day, startTime: `0${i + 7}:00`, endTime: `0${i + 7}:30` }, "owner"),
      ),
    );
    await db.pool.query(`UPDATE calendar_outbox SET status = 'done' WHERE event_item_id = $1`, [ok!.id]);
    await db.pool.query(`UPDATE calendar_outbox SET status = 'failed' WHERE event_item_id = $1`, [failed!.id]);
    await db.pool.query(`UPDATE calendar_outbox SET status = 'conflict', processed_at = now() WHERE event_item_id = $1`, [conflict!.id]);
    expect(await eventsWithSyncTrouble(db.pool, [ok!.id, failed!.id, conflict!.id])).toEqual(new Set([failed!.id, conflict!.id]));
  });
});
