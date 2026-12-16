import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runAction } from "@/actions/run";
import { syncCalendarList } from "@/domains/calendar/calendars";
import { createLocalEvent, updateLocalEvent } from "@/domains/calendar/events";
import { calendarsForSharing, listSharedOccurrences } from "@/domains/calendar/shared-calendar";
import { listAudit } from "@/lib/audit/audit";
import { withTransaction } from "@/lib/db";
import { addDays, localDate, startOfLocalDay } from "@/lib/time";
import { createTestDatabase, type TestDatabase } from "../support/database";

/**
 * L'espace « Calendrier » des proches (lot 16) contre une vraie base : seuls
 * les calendriers qu'Alex partage, et seulement titre, moment, lieu et nom du
 * calendrier — jamais les notes.
 */
let db: TestDatabase;
let common = "";
let personal = "";
const today = localDate();
const window = () => [startOfLocalDay(today), startOfLocalDay(addDays(today, 30))] as const;

beforeAll(async () => {
  db = await createTestDatabase("shared_calendar");
  await withTransaction(db.pool, async (client) => {
    await client.query(
      `INSERT INTO connectors (id, kind, label, enabled) VALUES ('agenda-test', 'demo-calendar', 'Agenda de test', false)`,
    );
    await syncCalendarList(
      client,
      "agenda-test",
      [
        { url: "https://calendrier.example.test/commun/", displayName: "Commun", color: null, ctag: null },
        { url: "https://calendrier.example.test/perso/", displayName: "Perso", color: null, ctag: null },
      ],
      { writable: true, actor: "system" },
    );
  });
  const ids = Object.fromEntries((await calendarsForSharing(db.pool)).map((c) => [c.displayName, c.id]));
  common = ids.Commun!;
  personal = ids.Perso!;
  const tomorrow = addDays(today, 1);
  await createLocalEvent(
    db.pool,
    {
      calendarId: common,
      title: "Dîner de famille",
      notes: "Note privée d'Alex",
      location: "Chez Camille",
      startDate: tomorrow,
      startTime: "19:00",
      endTime: "22:00",
    },
    "owner",
  );
  await createLocalEvent(db.pool, { calendarId: common, title: "Vacances", allDay: true, startDate: addDays(today, 3) }, "owner");
  await createLocalEvent(db.pool, { calendarId: personal, title: "Rendez-vous médical", startDate: tomorrow, startTime: "09:00" }, "owner");
});
afterAll(async () => {
  await db?.drop();
});

describe("partager un calendrier", () => {
  it("rien n'est partagé par défaut", async () => {
    expect((await calendarsForSharing(db.pool)).every((c) => !c.shared)).toBe(true);
    expect(await listSharedOccurrences(db.pool, ...window())).toEqual([]);
  });

  it("Alex seul partage ; ni une IA ni un proche", async () => {
    for (const principal of [
      { kind: "agent", agentId: "assistant" } as const,
      { kind: "member", userId: "camille", spaces: [{ space: "calendrier", level: "read" }] } as const,
    ]) {
      await expect(runAction(db.pool, principal, "calendar.calendar.share", { id: common, shared: true })).rejects.toMatchObject({
        code: "FORBIDDEN",
      });
    }
    await runAction(db.pool, { kind: "owner" }, "calendar.calendar.share", { id: common, shared: true });
    // Deux fois la même chose : rien de plus au journal.
    await runAction(db.pool, { kind: "owner" }, "calendar.calendar.share", { id: common, shared: true });
    expect((await listAudit(db.pool, { limit: 20 })).filter((a) => a.action === "members.calendar_shared")).toHaveLength(1);
    await expect(
      runAction(db.pool, { kind: "owner" }, "calendar.calendar.share", { id: "00000000-0000-4000-8000-000000000000", shared: true }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
});

describe("ce qu'un proche voit", () => {
  it("les événements des seuls calendriers partagés : titre, moment, lieu — jamais les notes", async () => {
    const seen = await listSharedOccurrences(db.pool, ...window());
    expect(seen.map((o) => [o.title, o.location, o.allDay, o.calendarName])).toEqual([
      ["Dîner de famille", "Chez Camille", false, "Commun"],
      ["Vacances", null, true, "Commun"],
    ]);
    expect(seen[0]!.day).toBe(addDays(today, 1));
    expect(seen[1]!.day).toBe(addDays(today, 3));
    const text = JSON.stringify(seen);
    for (const secret of ["Note privée", "Rendez-vous médical", "Perso"]) expect(text).not.toContain(secret);
  });

  it("un événement annulé disparaît ; un calendrier repris aussi", async () => {
    const dinner = (await db.pool.query<{ id: string }>(`SELECT id FROM items WHERE title = 'Dîner de famille'`)).rows[0]!.id;
    await updateLocalEvent(db.pool, dinner, { title: "Dîner de famille (déplacé)" }, "owner");
    expect((await listSharedOccurrences(db.pool, ...window())).map((o) => o.title)).toContain("Dîner de famille (déplacé)");
    await db.pool.query(`UPDATE calendar_events SET status = 'cancelled' WHERE item_id = $1`, [dinner]);
    expect((await listSharedOccurrences(db.pool, ...window())).map((o) => o.title)).toEqual(["Vacances"]);
    await runAction(db.pool, { kind: "owner" }, "calendar.calendar.share", { id: common, shared: false });
    expect(await listSharedOccurrences(db.pool, ...window())).toEqual([]);
  });
});
