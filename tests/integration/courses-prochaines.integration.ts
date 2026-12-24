import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { nextOccurrenceTitled } from "@/domains/calendar/events";
import { createItem } from "@/lib/items/items";
import { createTestDatabase, type TestDatabase } from "../support/database";

/**
 * « Prochaines courses » de la page Courses : la prochaine date d'un rendez-vous dont le titre contient
 * le mot « courses », contre une vraie base et un calendrier fictif.
 */
let db: TestDatabase;
let calendar = "";
const from = new Date("2026-03-02T00:00:00Z");
const to = new Date("2026-04-01T00:00:00Z");

async function event(title: string, start: string, options: { status?: string; override?: string } = {}) {
  const item = await createItem(db.pool, { kind: "event", title }, "owner");
  const startsAt = new Date(start);
  const endsAt = new Date(startsAt.getTime() + 3_600_000);
  await db.pool.query(
    `INSERT INTO calendar_events (item_id, calendar_id, href, uid, ics, starts_at, ends_at, recurring, status)
     VALUES ($1, $2, $3, $4, '', $5, $6, false, $7)`,
    [item.id, calendar, `/fictif/${item.id}.ics`, `uid-${item.id}`, startsAt, endsAt, options.status ?? "confirmed"],
  );
  await db.pool.query(
    "INSERT INTO calendar_occurrences (event_item_id, starts_at, ends_at, all_day, title) VALUES ($1, $2, $3, false, $4)",
    [item.id, startsAt, endsAt, options.override ?? null],
  );
  return item.id;
}

beforeAll(async () => {
  db = await createTestDatabase("courses_prochaines");
  await db.pool.query(
    `INSERT INTO connectors (id, kind, label, enabled, config) VALUES ('cal-fictif', 'icloud-caldav', 'Agenda fictif', true, '{}') ON CONFLICT DO NOTHING`,
  );
  calendar = (
    await db.pool.query<{ id: string }>(
      `INSERT INTO calendars (connector_id, remote_url, display_name) VALUES ('cal-fictif', 'https://cal.example.test/fictif/', 'Fictif') RETURNING id`,
    )
  ).rows[0]!.id;
});

afterAll(async () => {
  await db?.drop();
});

describe("prochaines courses", () => {
  it("ne trouve rien tant qu'aucun rendez-vous ne parle de courses", async () => {
    await event("Course à pied", "2026-03-03T08:00:00Z");
    await event("Concours de pétanque", "2026-03-04T08:00:00Z");
    expect(await nextOccurrenceTitled(db.pool, "courses", from, to)).toBeNull();
  });

  it("prend la plus proche, sans les annulées ni celles hors de la période, quelle que soit la casse", async () => {
    await event("Courses annulées", "2026-03-05T08:00:00Z", { status: "cancelled" });
    await event("Courses d'avant", "2026-03-01T08:00:00Z");
    const later = await event("COURSES du foyer", "2026-03-14T09:00:00Z");
    const sooner = await event("Faire les courses", "2026-03-07T09:00:00Z");
    await event("Courses d'avril", "2026-04-04T09:00:00Z");
    expect(await nextOccurrenceTitled(db.pool, "courses", from, to)).toMatchObject({
      eventId: sooner,
      title: "Faire les courses",
      allDay: false,
    });
    expect(await nextOccurrenceTitled(db.pool, "courses", new Date("2026-03-08T00:00:00Z"), to)).toMatchObject({ eventId: later });
  });

  it("lit le titre propre à une date d'une série, et ne coupe pas le mot", async () => {
    const renamed = await event("Samedi matin", "2026-03-06T09:00:00Z", { override: "Courses et marché" });
    expect(await nextOccurrenceTitled(db.pool, "courses", from, to)).toMatchObject({ eventId: renamed, title: "Courses et marché" });
    // Le mot reçu reste un mot : aucun caractère d'expression régulière ne passe.
    expect(await nextOccurrenceTitled(db.pool, ".*", from, to)).toBeNull();
  });
});
