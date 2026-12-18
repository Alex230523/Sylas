import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { listAudit } from "@/lib/audit/audit";
import { generateKey, parseKeyring } from "@/lib/crypto/field-encryption";
import { listEvents } from "@/lib/events/events";
import { getItem } from "@/lib/items/items";
import { listNotifications } from "@/lib/notifications/notifications";
import { addDays, localDate, zonedTimeToInstant } from "@/lib/time";
import { NotionClient } from "@/connectors/notion/client";
import { applyHabitsPlan, buildHabitsPlan } from "@/connectors/notion/habits";
import { saveDailyMetrics } from "@/domains/health/metrics";
import { captureDay, getEntry, isWritten, listEntryDays, moodSeries, saveEntry } from "@/domains/journal/entries";
import { archiveHabit, checkHabit, createHabit, habitBoard, updateHabit } from "@/domains/journal/habits";
import { createManualWorkout, recordArrival } from "@/domains/sport/workouts";
import { createTask, setTaskStatus } from "@/domains/tasks/tasks";
import { autoHabits, eveningJournal } from "@/automations/sport-reminders";
import { createTestDatabase, type TestDatabase } from "../support/database";

/**
 * Journal et habitudes du lot 5 (ADR 0029) contre PostgreSQL : habitudes
 * cochées à la main et seules, import du Habits Tracker de Notion (fausse
 * API, contenu FICTIF), journal du soir chiffré et sa journée notée.
 */
let db: TestDatabase;
const keyring = parseKeyring(`test:${generateKey()}`);
const today = localDate();
const yesterday = addDays(today, -1);

beforeAll(async () => {
  db = await createTestDatabase("journal");
  // Les habitudes semées par la migration 0049 (celles d'Alex) ne servent pas ici : on part d'une liste vide.
  await db.pool.query(`DELETE FROM habits`);
});

afterAll(async () => {
  await db?.drop();
});

describe("habitudes", () => {
  let reading = "";
  let gym = "";

  it("crée une habitude, la coche, la décoche, et compte la série", async () => {
    reading = await createHabit(db.pool, { name: "Lecture fictive", frequency: "daily" }, "owner");
    for (const day of [addDays(today, -3), addDays(today, -2), yesterday]) await checkHabit(db.pool, reading, { day, done: true }, "owner");
    let board = await habitBoard(db.pool, today);
    expect(board[0]).toMatchObject({ state: "none", streak: { value: 3, unit: "jours" }, scheduled: true });
    await checkHabit(db.pool, reading, { day: today, done: true }, "owner");
    board = await habitBoard(db.pool, today);
    expect(board[0]).toMatchObject({ state: "done", automatic: false, streak: { value: 4 } });
    expect(board[0]!.recent.at(-1)).toEqual({ day: today, done: true, scheduled: true });
    await checkHabit(db.pool, reading, { day: today, done: false }, "owner");
    expect((await habitBoard(db.pool, today))[0]).toMatchObject({ state: "undone", streak: { value: 3 } });
    await expect(checkHabit(db.pool, reading, { day: addDays(today, 1), done: true }, "owner")).rejects.toThrow(/aujourd'hui/);
    // Ni le nom de l'habitude, ni rien d'autre que son identifiant dans le journal d'événements.
    expect(JSON.stringify(await listEvents(db.pool, { limit: 20 }))).not.toContain("Lecture fictive");
  });

  it("refuse une fréquence incohérente", async () => {
    await expect(createHabit(db.pool, { name: "Sans jour", frequency: "weekdays", weekdays: [] }, "owner")).rejects.toThrow();
    await expect(createHabit(db.pool, { name: "Sans nombre", frequency: "weekly" }, "owner")).rejects.toThrow();
  });

  it("se coche seule après une séance ou une nuit, sans revenir sur un choix d'Alex", async () => {
    gym = await createHabit(db.pool, { name: "Sport fictif", autoRule: { kind: "workout", sport: null, minMinutes: 30 } }, "owner");
    const sleep = await createHabit(db.pool, { name: "Dormir fictif", autoRule: { kind: "sleep", minHours: 7 } }, "owner");
    await updateHabit(db.pool, reading, { name: "Lecture fictive", autoRule: { kind: "steps", min: 5000 } }, "owner");
    // 0 h 30 : jamais « dans le futur », même si la suite tourne juste après minuit (une séance à 7 h échouait avant 6 h).
    await createManualWorkout(db.pool, { sport: "strength", day: today, time: "00:30", durationMinutes: 45 }, "owner");
    await saveDailyMetrics(db.pool, keyring, [
      {
        kind: "sleep",
        day: today,
        value: { asleepHours: 7.4, inBedHours: 8, deepHours: 1, remHours: 1.5, coreHours: 4.9, awakeHours: 0.2, start: null, end: null },
      },
      { kind: "steps", day: today, value: 12000 },
    ]);
    const checked = await autoHabits(db.pool, keyring, today, "automation:habitudes-automatiques", false);
    // Sport et nuit cochés ; la lecture, décochée à la main aujourd'hui, ne l'est pas malgré les pas.
    expect(checked).toBe(2);
    const board = await habitBoard(db.pool, today);
    expect(board.find((h) => h.habit.id === gym)).toMatchObject({ state: "done", automatic: true });
    expect(board.find((h) => h.habit.id === sleep)).toMatchObject({ state: "done", automatic: true });
    expect(board.find((h) => h.habit.id === reading)).toMatchObject({ state: "undone" });
    expect(await autoHabits(db.pool, keyring, today, "automation:habitudes-automatiques", false)).toBe(0);
  });

  it("arrête une habitude sans perdre ses coches", async () => {
    await archiveHabit(db.pool, gym, "owner");
    expect((await habitBoard(db.pool, today)).map((h) => h.habit.id)).not.toContain(gym);
    expect((await db.pool.query(`SELECT 1 FROM habit_checks WHERE habit_id = $1`, [gym])).rowCount).toBe(1);
    expect((await listAudit(db.pool, { limit: 20 })).some((a) => a.action === "journal.habit_archived")).toBe(true);
  });
});

describe("import du Habits Tracker de Notion", () => {
  const requests: string[] = [];
  const page = (id: string, date: string | null, title: string, boxes: Record<string, boolean>, extra: Record<string, unknown> = {}) => ({
    id,
    in_trash: false,
    created_time: `${addDays(today, -40)}T09:00:00.000Z`,
    properties: {
      jour: { id: "title", type: "title", title: [{ plain_text: title }] },
      Date: { id: "d", type: "date", date: date ? { start: date } : null },
      ...Object.fromEntries(
        Object.entries(boxes).map(([name, checked], i) => [name, { id: `c${i}`, type: "checkbox", checkbox: checked }]),
      ),
      Progrès: { id: "f", type: "formula", formula: { number: 0.5 } },
      ...extra,
    },
  });
  const fakeFetch: typeof fetch = async (input) => {
    const path = new URL(String(input)).pathname.replace("/v1", "");
    requests.push(path);
    const respond = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
    if (path === "/databases/base-habitudes") return respond({ data_sources: [{ id: "ds-habitudes", name: "Habitudes" }] });
    if (path === "/data_sources/ds-habitudes") {
      return respond({
        id: "ds-habitudes",
        properties: {
          jour: { id: "title", type: "title" },
          Date: { id: "d", type: "date" },
          "Étirements ": { id: "c0", type: "checkbox" },
          "Eau 2 L": { id: "c1", type: "checkbox" },
          Progrès: { id: "f", type: "formula" },
        },
      });
    }
    if (path === "/data_sources/ds-habitudes/query") {
      return respond({
        results: [
          page("p1", addDays(today, -3), "Lundi", { "Étirements ": true, "Eau 2 L": false }),
          page("p2", null, `Jour ${addDays(today, -2)}`, { "Étirements ": true, "Eau 2 L": true }),
          page("p3", null, "Sans date", { "Étirements ": false, "Eau 2 L": true }),
          { ...page("p4", addDays(today, -1), "Corbeille", { "Étirements ": true, "Eau 2 L": true }), in_trash: true },
        ],
        has_more: false,
        next_cursor: null,
      });
    }
    return new Response(JSON.stringify({ message: "introuvable" }), { status: 404 });
  };

  it("lit les cases à cocher comme des habitudes et les jours cochés, puis importe sans doublon", async () => {
    const notion = new NotionClient("secret_test_notion", { fetch: fakeFetch, minIntervalMs: 0 });
    const plan = await buildHabitsPlan(notion, "base-habitudes");
    expect(plan).toMatchObject({ pages: 3, undated: 0 });
    // La page sans date ni titre daté prend son jour de création.
    expect(plan.habits).toEqual([
      { externalId: "ds-habitudes:c0", name: "Étirements", days: [addDays(today, -3), addDays(today, -2)] },
      { externalId: "ds-habitudes:c1", name: "Eau 2 L", days: [addDays(today, -40), addDays(today, -2)] },
    ]);
    const counts = await applyHabitsPlan(db.pool, plan, "owner");
    expect(counts).toEqual({ habitsCreated: 2, habitsExisting: 0, checks: 4 });
    expect(await applyHabitsPlan(db.pool, plan, "owner")).toEqual({ habitsCreated: 0, habitsExisting: 2, checks: 0 });
    const board = await habitBoard(db.pool, today);
    expect(board.find((h) => h.habit.name === "Étirements")).toMatchObject({ habit: { source: "notion", frequency: "daily" } });
    expect((await listEvents(db.pool, { type: "import.notion_habits_completed", limit: 2 }))[0]?.payload).toEqual({
      habits: 0,
      checks: 0,
      existing: 2,
    });
    expect(requests.every((p) => !p.includes("/pages/"))).toBe(true);
  });
});

describe("journal du soir", () => {
  it("note la journée et invite à écrire, une seule fois, sans rien d'intime dans la notification", async () => {
    // Une heure fixe DU JOUR TESTÉ, à Bruxelles (plan unique 04) : « une heure plus tôt » tombait la veille quand la CI
    // tournait entre minuit et une heure (CI 298, job 154747995036 : 23 h 08 UTC le 17/12, soit 00 h 08 le 18 à Bruxelles).
    const arrival = zonedTimeToInstant(today, "09:00");
    await recordArrival(db.pool, { lieu: "Salle fictive" }, "owner", { now: arrival });
    const task = await createTask(db.pool, { title: "Rendre le livre fictif", status: "todo" }, "owner");
    await setTaskStatus(db.pool, task.id, "done", "owner");
    expect(await isWritten(db.pool, today)).toBe(false);
    const result = await eveningJournal(db.pool, keyring, today, "automation:journal-du-soir", false);
    expect(result).toEqual({ captured: true, notified: true });
    const entry = await getEntry(db.pool, keyring, today);
    expect(entry?.facts?.tasksDone).toContain("Rendre le livre fictif");
    expect(entry?.facts?.places).toContain("Salle fictive");
    expect(entry?.facts?.habits.map((h) => h.name)).toContain("Lecture fictive");
    expect(entry?.writtenAt).toBeNull();
    expect((await getItem(db.pool, entry!.id))?.title).toMatch(/^Journal du \d{1,2} \S+ \d{4}$/);
    const again = await eveningJournal(db.pool, keyring, today, "automation:journal-du-soir", false);
    expect(again.notified).toBe(false);
    const notes = (await listNotifications(db.pool, { limit: 10 })).filter((n) => n.source === "journal");
    expect(notes).toHaveLength(1);
    expect(notes[0]).toMatchObject({ title: "Ton journal du jour t'attend", href: "/journal", push: true });
  });

  it("chiffre le texte et la journée ; l'humeur reste lisible pour le calendrier", async () => {
    const entry = await saveEntry(db.pool, keyring, today, { text: "Une journée fictive, calme et lumineuse.", mood: 4 }, "owner");
    expect(entry).toMatchObject({ mood: 4, text: "Une journée fictive, calme et lumineuse." });
    expect(entry.writtenAt).not.toBeNull();
    const raw = (
      await db.pool.query<{ text_encrypted: string; facts_encrypted: string }>(
        `SELECT text_encrypted, facts_encrypted FROM journal_entries`,
      )
    ).rows;
    expect(JSON.stringify(raw)).not.toMatch(/lumineuse|Rendre le livre|Salle fictive/);
    expect(await isWritten(db.pool, today)).toBe(true);
    expect((await eveningJournal(db.pool, keyring, today, "automation:journal-du-soir", false)).notified).toBe(false);
    expect((await moodSeries(db.pool, today, 3)).at(-1)).toEqual({ day: today, mood: 4 });
    expect((await listEntryDays(db.pool, yesterday, today))[0]).toMatchObject({ day: today, mood: 4, written: true });
    // Le journal d'événements ne dit que « écrit », jamais le texte ni l'humeur.
    const written = await listEvents(db.pool, { type: "journal.entry_written", limit: 1 });
    expect(written[0]?.payload).toEqual({ first: true });
    await saveEntry(db.pool, keyring, today, { text: "" }, "owner");
    expect((await getEntry(db.pool, keyring, today))?.text).toBeNull();
  });

  it("écrit un jour passé, jamais un jour à venir", async () => {
    await saveEntry(db.pool, keyring, yesterday, { mood: 2 }, "owner");
    expect((await getEntry(db.pool, keyring, yesterday))?.facts).not.toBeNull();
    await expect(saveEntry(db.pool, keyring, addDays(today, 1), { mood: 3 }, "owner")).rejects.toThrow(/à venir/);
    await expect(captureDay(db.pool, keyring, addDays(today, 1), "owner")).rejects.toThrow(/jour invalide/);
  });
});
