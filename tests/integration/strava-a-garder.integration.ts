import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { remindUnkeptRuns } from "@/automations/sport-reminders";
import { localDate } from "@/lib/time";
import { markRead } from "@/lib/notifications/notifications";
import { purgeStravaCache, saveStravaActivities, type StravaActivity } from "@/domains/sport/strava";
import { createManualWorkout } from "@/domains/sport/workouts";
import { createTestDatabase, type TestDatabase } from "../support/database";

/**
 * « Courses Strava à garder » (31/12/2026) : le rappel de la veille, une fois par jour, sans rien du cache Strava
 * dedans, et effacé avec lui au bout de 7 jours. Activités FICTIVES.
 */
let db: TestDatabase;
const now = new Date();
const today = localDate(now);
const hoursAgo = (h: number) => new Date(now.getTime() - h * 3_600_000);
const activity = (id: string, startedAt: Date, sportType = "Run"): StravaActivity => ({
  id,
  name: `Sortie fictive ${id}`,
  sportType,
  startedAt,
  distanceM: 8200,
  movingSeconds: 2700,
  elevationGainM: null,
  kudos: null,
  achievements: null,
  gearId: null,
});
const notifications = async () =>
  (
    await db.pool.query<{ id: string; title: string; body: string; href: string; push: boolean }>(
      `SELECT id, title, body, href, push FROM notifications WHERE source = 'strava' ORDER BY created_at`,
    )
  ).rows;
const connector = (enabled: boolean) =>
  db.pool.query(
    `INSERT INTO connectors (id, kind, label, enabled, config) VALUES ('strava', 'strava', 'Strava', $1, '{}')
     ON CONFLICT (id) DO UPDATE SET enabled = EXCLUDED.enabled`,
    [enabled],
  );

beforeAll(async () => {
  db = await createTestDatabase("strava_a_garder");
});

afterAll(async () => {
  await db?.drop();
});

describe("rappel de la veille", () => {
  it("Strava pas branché, ou coupé : rien", async () => {
    expect(await remindUnkeptRuns(db.pool, now, today, false)).toMatchObject({ notified: false, skipped: expect.any(String) });
    await connector(false);
    expect(await remindUnkeptRuns(db.pool, now, today, false)).toMatchObject({ notified: false, skipped: expect.any(String) });
    await connector(true);
  });

  it("une course récente, ou une sortie à vélo sur le départ : pas de rappel", async () => {
    // 6 jours et 2 heures : il lui reste 22 heures. 2 jours : il en reste 120.
    await saveStravaActivities(db.pool, "strava", [activity("9001", hoursAgo(146), "Ride"), activity("9002", hoursAgo(48))], now);
    expect(await remindUnkeptRuns(db.pool, now, today, false)).toEqual({ leaving: 0, notified: false });
    expect(await notifications()).toEqual([]);
  });

  it("une course sur le départ déjà gardée (séance à 15 minutes près) : pas de rappel", async () => {
    const start = hoursAgo(150);
    await saveStravaActivities(db.pool, "strava", [activity("9003", start)], now);
    const day = localDate(start);
    const time = start.toLocaleTimeString("en-GB", { timeZone: "Europe/Brussels", hour: "2-digit", minute: "2-digit" });
    await createManualWorkout(db.pool, { sport: "running", day, time, durationMinutes: 45, distanceKm: 8 }, "owner");
    expect(await remindUnkeptRuns(db.pool, now, today, false)).toEqual({ leaving: 0, notified: false });
  });

  it("une course sur le départ, pas gardée : un rappel, sans nom, sans distance, sans nombre", async () => {
    await saveStravaActivities(db.pool, "strava", [activity("9004", hoursAgo(145)), activity("9005", hoursAgo(160))], now);
    expect(await remindUnkeptRuns(db.pool, now, today, true)).toEqual({ leaving: 2, notified: true });
    expect(await notifications()).toEqual([]);
    expect(await remindUnkeptRuns(db.pool, now, today, false)).toEqual({ leaving: 2, notified: true });
    const [sent, ...others] = await notifications();
    expect(others).toEqual([]);
    expect(sent).toMatchObject({ href: "/sport/importer", push: true });
    const text = `${sent!.title} ${sent!.body}`;
    expect(text).not.toMatch(/fictive|9004|8[,.]2|\d/);
  });

  it("une fois par jour, même lu", async () => {
    expect(await remindUnkeptRuns(db.pool, now, today, false)).toEqual({ leaving: 2, notified: false });
    await markRead(db.pool, [(await notifications())[0]!.id]);
    expect(await remindUnkeptRuns(db.pool, now, today, false)).toEqual({ leaving: 2, notified: false });
    expect(await notifications()).toHaveLength(1);
  });

  it("le rappel s'efface avec le cache, au bout de 7 jours", async () => {
    expect((await purgeStravaCache(db.pool, new Date(now.getTime() + 6 * 86_400_000))).notifications).toBe(0);
    expect((await purgeStravaCache(db.pool, new Date(now.getTime() + 7 * 86_400_000 + 60_000))).notifications).toBe(1);
    expect(await notifications()).toEqual([]);
  });
});
