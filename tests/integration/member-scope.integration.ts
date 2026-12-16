import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { syncCalendarList } from "@/domains/calendar/calendars";
import { createLocalEvent } from "@/domains/calendar/events";
import { listSharedOccurrences, setCalendarShared } from "@/domains/calendar/shared-calendar";
import { sharedHome } from "@/domains/home/shared-home";
import { checkCover, createBook } from "@/domains/inventory/books";
import { openLoan } from "@/domains/inventory/loans";
import { listSharedBooks, sharedBookCover } from "@/domains/inventory/shared-library";
import { setMemberSpaces } from "@/domains/members/members";
import { assignProfile, memberStreameo } from "@/domains/streameo/shared-streameo";
import { ingestPlayback } from "@/domains/streameo/watch";
import { saveJournal } from "@/domains/travel/journal";
import { getSharedTrip, isSharedTripPhoto, listSharedTrips, shareTrip } from "@/domains/travel/shared-trips";
import { addStop, createTrip, updateTrip } from "@/domains/travel/trips";
import { createTask } from "@/domains/tasks/tasks";
import { withTransaction } from "@/lib/db";
import { withMemberScope } from "@/lib/db/member-scope";
import { addDays, localDate, startOfLocalDay } from "@/lib/time";
import { createTestDatabase, type TestDatabase } from "../support/database";

/**
 * La seconde barrière des proches (lot 16, ADR 0046, migration 0041) : sous
 * `withMemberScope`, PostgreSQL lui-même ne rend que les colonnes accordées au
 * rôle `sylas_member` et les lignes que les espaces du proche ouvrent. Ces
 * tests passent par la base, pas par le code de SYLAS : une requête « oubliée »
 * ou trop large y est refusée.
 */
let db: TestDatabase;
let tripId = "";
let secretTrip = "";
const today = localDate();
const PHOTO = "0b1c2d3e-4f50-4a6b-8c7d-9e0f1a2b3c4d";
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01]);
const asCamille = <T>(read: Parameters<typeof withMemberScope<T>>[2]) => withMemberScope(db.pool, "camille", read);
const asLea = <T>(read: Parameters<typeof withMemberScope<T>>[2]) => withMemberScope(db.pool, "lea", read);

beforeAll(async () => {
  db = await createTestDatabase("member_scope");
  for (const id of ["alex", "camille", "lea"]) {
    await db.pool.query(
      `INSERT INTO "user" (id, name, email, "emailVerified", "createdAt", "updatedAt") VALUES ($1, initcap($1), $1 || '@example.test', false, now(), now())`,
      [id],
    );
  }
  await setMemberSpaces(
    db.pool,
    "camille",
    (["livres", "calendrier", "maison", "streameo", "vacances"] as const).map((space) => ({
      space,
      level: space === "calendrier" ? ("read" as const) : ("write" as const),
    })),
    "owner",
  );
  // Léa n'a aucun espace.

  // Livres : un livre, une envie, un livre prêté.
  await createBook(db.pool, { title: "Roman fictif", status: "read", rating: 2, notes: "Note privée" }, "owner", {
    cover: checkCover(JPEG),
  });
  await createBook(db.pool, { title: "Envie secrète", status: "wishlist" }, "owner");
  const lent = await createBook(db.pool, { title: "Essai prêté", status: "to_read" }, "owner");
  await openLoan(db.pool, lent.id, { personName: "Voisin fictif" }, "owner");

  // Calendrier : un calendrier partagé, un privé.
  await withTransaction(db.pool, async (client) => {
    await client.query(`INSERT INTO connectors (id, kind, label, enabled) VALUES ('agenda-test', 'demo-calendar', 'Agenda', false)`);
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
  const calendars = (await db.pool.query<{ id: string; display_name: string }>(`SELECT id, display_name FROM calendars`)).rows;
  const common = calendars.find((c) => c.display_name === "Commun")!.id;
  const personal = calendars.find((c) => c.display_name === "Perso")!.id;
  await setCalendarShared(db.pool, { id: common, shared: true }, "owner");
  await createLocalEvent(
    db.pool,
    { calendarId: common, title: "Dîner commun", notes: "Note de l'agenda", startDate: addDays(today, 1), startTime: "19:00" },
    "owner",
  );
  await createLocalEvent(
    db.pool,
    { calendarId: personal, title: "Rendez-vous privé", startDate: addDays(today, 1), startTime: "09:00" },
    "owner",
  );

  // Maison : une lampe, une serrure, une scène.
  await db.pool.query(
    `INSERT INTO home_entities (entity_id, domain, name, area, state, attributes) VALUES
       ('light.salon', 'light', 'Lampe du salon', 'Salon', 'on', '{}'),
       ('lock.entree', 'lock', 'Porte d''entrée', 'Entrée', 'unlocked', '{}'),
       ('scene.film', 'scene', 'Soirée film', NULL, 'unknown', '{}'),
       ('cover.garage', 'cover', 'Garage', NULL, 'closed', '{"deviceClass":"garage"}')`,
  );

  // Streameo : un profil relié à Camille, un à Alex.
  const play = (id: string, profile: { id: string; name: string }, title: string) => ({
    id,
    type: "progress",
    at: new Date(Date.now() - 30 * 60_000).toISOString(),
    profile,
    media: { id: `m-${id}`, kind: "movie", title, durationSeconds: 6000 },
    positionSeconds: 1200,
  });
  await ingestPlayback(
    db.pool,
    {
      events: [
        play("a", { id: "p-alex", name: "Alex" }, "Film d'Alex"),
        play("c", { id: "p-camille", name: "Camille" }, "Film de Camille"),
      ],
    },
    "connector:streameo",
  );
  await assignProfile(db.pool, { profileId: "p-camille", userId: "camille" }, "owner");

  // Vacances : un voyage partagé (avec budget et carnet), un voyage secret, une tâche sans rapport.
  tripId = await createTrip(db.pool, { title: "Voyage partagé", startsOn: addDays(today, 20), endsOn: addDays(today, 22) }, "owner");
  await updateTrip(db.pool, tripId, { budget: 999 }, "owner");
  await saveJournal(db.pool, tripId, "Carnet secret", "owner");
  await addStop(db.pool, tripId, { place: { name: "Porto", countryCode: "pt" } }, "owner");
  await db.pool.query(`INSERT INTO trip_photos (trip_id, asset_id, taken_at, local_day) VALUES ($1, $2, now(), $3)`, [
    tripId,
    PHOTO,
    today,
  ]);
  await shareTrip(db.pool, { tripId, userIds: ["camille"] }, "owner");
  secretTrip = await createTrip(db.pool, { title: "Voyage secret", startsOn: addDays(today, 40), endsOn: addDays(today, 41) }, "owner");
  await createTask(db.pool, { title: "Tâche privée d'Alex", contextId: "perso" }, "owner").catch(() =>
    createTask(db.pool, { title: "Tâche privée d'Alex" }, "owner"),
  );
});
afterAll(async () => {
  await db?.drop();
});

describe("les espaces se lisent sous le rôle des proches", () => {
  it("chaque lecture d'espace donne sous la barrière ce qu'elle donne au-dessus", async () => {
    expect((await asCamille((c) => listSharedBooks(c, "camille"))).map((b) => [b.title, b.available])).toEqual([
      ["Essai prêté", false],
      ["Roman fictif", true],
    ]);
    const book = (await db.pool.query<{ id: string }>(`SELECT id FROM items WHERE title = 'Roman fictif'`)).rows[0]!.id;
    expect(await asCamille((c) => sharedBookCover(c, book))).not.toBeNull();
    const window = [startOfLocalDay(today), startOfLocalDay(addDays(today, 30))] as const;
    expect((await asCamille((c) => listSharedOccurrences(c, ...window))).map((o) => o.title)).toEqual(["Dîner commun"]);
    expect((await asCamille(sharedHome)).rooms.flatMap((r) => r.devices.map((d) => d.entityId))).toEqual(["light.salon"]);
    expect((await asCamille((c) => memberStreameo(c, "camille"))).resume.map((w) => w.label)).toEqual(["Film de Camille"]);
    expect((await asCamille((c) => listSharedTrips(c, "camille"))).map((t) => t.title)).toEqual(["Voyage partagé"]);
    const trip = (await asCamille((c) => getSharedTrip(c, "camille", tripId)))!;
    expect(trip.itinerary.map((s) => s.name)).toEqual(["Porto"]);
    expect(await asCamille((c) => isSharedTripPhoto(c, "camille", tripId, PHOTO))).toBe(true);
  });

  it("un proche sans espace ne voit rien, même en demandant pour un autre", async () => {
    expect(await asLea((c) => listSharedBooks(c, "lea"))).toEqual([]);
    expect(await asLea((c) => listSharedTrips(c, "camille"))).toEqual([]);
    expect(await asLea((c) => getSharedTrip(c, "camille", tripId))).toBeNull();
    expect(await asLea((c) => memberStreameo(c, "camille"))).toMatchObject({ profiles: [], resume: [] });
    expect((await asLea(sharedHome)).rooms).toEqual([]);
  });
});

describe("la base refuse ce que le code n'aurait pas dû demander", () => {
  const denied = (sql: string, as = asCamille) => expect(as((c) => c.query(sql))).rejects.toMatchObject({ code: "42501" });

  it("les colonnes privées : note d'un livre, à qui il est prêté, budget et carnet d'un voyage, objet iCalendar, GPS", async () => {
    await denied(`SELECT rating FROM books`);
    await denied(`SELECT person_name FROM loans`);
    await denied(`SELECT budget_cents FROM trips`);
    await denied(`SELECT journal FROM trips`);
    await denied(`SELECT ics FROM calendar_events`);
    await denied(`SELECT latitude FROM trip_photos`);
    await denied(`SELECT summary FROM items`);
    await denied(`SELECT * FROM tasks`);
  });

  it("les tables hors des espaces : santé, finances, mails, connecteurs, journal, comptes", async () => {
    for (const table of ["connectors", "audit_log", "events", "session", "account", "member_invitations", "contexts"]) {
      await denied(`SELECT 1 FROM ${table} LIMIT 1`);
    }
  });

  it("les lignes hors des espaces : envies, calendrier privé, serrure, profil d'Alex, voyage secret, tâches d'Alex", async () => {
    const titles = (await asCamille((c) => c.query<{ title: string }>(`SELECT title FROM items ORDER BY title`))).rows.map((r) => r.title);
    expect(titles).not.toContain("Envie secrète");
    expect(titles).not.toContain("Rendez-vous privé");
    expect(titles).not.toContain("Voyage secret");
    expect(titles).not.toContain("Tâche privée d'Alex");
    expect(titles).toContain("Voyage partagé");
    expect((await asCamille((c) => c.query(`SELECT entity_id FROM home_entities ORDER BY 1`))).rows).toEqual([
      { entity_id: "light.salon" },
    ]);
    expect((await asCamille((c) => c.query(`SELECT id FROM media_profiles`))).rows).toEqual([{ id: "p-camille" }]);
    expect((await asCamille((c) => c.query(`SELECT item_id FROM trips`))).rows).toEqual([{ item_id: tripId }]);
    expect((await asCamille((c) => c.query(`SELECT user_id FROM member_spaces WHERE user_id = 'lea'`))).rows).toEqual([]);
    expect(secretTrip).not.toBe(tripId);
  });

  it("le rôle ne se connecte pas, et SYLAS n'hérite pas de ses droits", async () => {
    const role = (await db.pool.query(`SELECT rolcanlogin, rolinherit FROM pg_roles WHERE rolname = 'sylas_member'`)).rows;
    expect(role).toEqual([{ rolcanlogin: false, rolinherit: false }]);
    const grant = (
      await db.pool.query(
        `SELECT m.inherit_option, m.set_option FROM pg_auth_members m
          WHERE m.roleid = (SELECT oid FROM pg_roles WHERE rolname = 'sylas_member') AND m.member = (SELECT oid FROM pg_roles WHERE rolname = current_user)`,
      )
    ).rows;
    expect(grant).toEqual([{ inherit_option: false, set_option: true }]);
  });

  it("rien ne s'écrit, et le rôle ne survit pas à la lecture", async () => {
    await expect(asCamille((c) => c.query(`UPDATE home_entities SET state = 'off'`))).rejects.toMatchObject({ code: "25006" });
    // La connexion suivante du pool est redevenue SYLAS : elle lit tout.
    const row = (
      await db.pool.query<{ who: string; budget: string }>(
        `SELECT current_user AS who, budget_cents::text AS budget FROM trips WHERE item_id = $1`,
        [tripId],
      )
    ).rows[0]!;
    expect(row.budget).toBe("99900");
    expect(row.who).not.toBe("sylas_member");
  });
});
