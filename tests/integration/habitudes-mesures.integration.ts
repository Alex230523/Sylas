import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { listAudit } from "@/lib/audit/audit";
import { generateKey, parseKeyring } from "@/lib/crypto/field-encryption";
import { listEvents } from "@/lib/events/events";
import { addDays, localDate } from "@/lib/time";
import { saveDailyMetrics } from "@/domains/health/metrics";
import { checkHabit, createHabit, habitBoard, habitHistoryViews, setHabitMeasure, updateHabit } from "@/domains/journal/habits";
import { createTestDatabase, type TestDatabase } from "../support/database";

/**
 * Habitudes mesurées (plan unique 23) contre PostgreSQL : pages et dernier écran notés à la main,
 * minutes de pleine conscience lues dans Apple Santé seulement avec le trousseau, et ce que
 * l'historique en tire. Contenu FICTIF.
 */
let db: TestDatabase;
const keyring = parseKeyring(`test:${generateKey()}`);
const today = localDate();
const yesterday = addDays(today, -1);

beforeAll(async () => {
  db = await createTestDatabase("habitudes_mesures");
  await db.pool.query(`DELETE FROM habits`);
});

afterAll(async () => {
  await db?.drop();
});

describe("habitudes mesurées", () => {
  let reading = "";
  let screen = "";
  let meditation = "";

  it("note des pages : 5 sur 10 à moitié, 0 manqué, rien noté mesure absente", async () => {
    reading = await createHabit(db.pool, { name: "Lecture fictive", frequency: "daily", measure: { kind: "pages", target: 10 } }, "owner");
    await setHabitMeasure(db.pool, reading, { day: today, value: 5 }, "owner", today);
    await setHabitMeasure(db.pool, reading, { day: yesterday, value: 0 }, "owner", today);
    await setHabitMeasure(db.pool, reading, { day: addDays(today, -3), value: 12 }, "owner", today);
    const views = await habitHistoryViews(db.pool, today);
    const row = views["14j"].find((r) => r.habit.id === reading)!;
    expect(row.cells.at(-1)).toMatchObject({ state: "partial", value: 5 });
    expect(row.cells.at(-2)).toMatchObject({ state: "missed", value: 0 });
    expect(row.cells.at(-3)).toMatchObject({ state: "absent", value: null });
    expect(row.cells.at(-4)).toMatchObject({ state: "done", value: 12 });
    expect(row.stats).toMatchObject({ measured: 3, met: 1, done: 1, partial: 1, missed: 1 });
    expect(row.stats.average).toBeCloseTo(17 / 3);
    // Sur Aujourd'hui : la quantité du jour, à côté de la jauge.
    expect((await habitBoard(db.pool, today)).find((h) => h.habit.id === reading)!.measured).toEqual({ day: today, value: 5 });
    // Ni la valeur ni le nom dans l'événement.
    const events = JSON.stringify(await listEvents(db.pool, { limit: 10 }));
    expect(events).toContain("habit.measured");
    expect(events).not.toContain("Lecture fictive");
  });

  it("efface une mesure : le jour redevient « mesure absente »", async () => {
    await setHabitMeasure(db.pool, reading, { day: yesterday, value: null }, "owner", today);
    const row = (await habitHistoryViews(db.pool, today))["14j"].find((r) => r.habit.id === reading)!;
    expect(row.cells.at(-2)!.state).toBe("absent");
  });

  it("la coche d'Alex compte comme faite, même avec une mesure partielle", async () => {
    await checkHabit(db.pool, reading, { day: today, done: true }, "owner");
    const row = (await habitHistoryViews(db.pool, today))["14j"].find((r) => r.habit.id === reading)!;
    expect(row.cells.at(-1)!.state).toBe("done");
  });

  it("le dernier écran à 00 h 15 se range sur la soirée de la veille", async () => {
    screen = await createHabit(
      db.pool,
      { name: "Écran fictif", frequency: "daily", measure: { kind: "bedtime", target: "23:00" } },
      "owner",
    );
    await setHabitMeasure(db.pool, screen, { day: yesterday, time: "00:15" }, "owner", today);
    await setHabitMeasure(db.pool, screen, { day: addDays(today, -2), time: "22:40" }, "owner", today);
    const row = (await habitHistoryViews(db.pool, today))["14j"].find((r) => r.habit.id === screen)!;
    expect(row.cells.at(-2)).toMatchObject({ state: "missed", value: 24 * 60 + 15 });
    expect(row.cells.at(-3)).toMatchObject({ state: "done", value: 22 * 60 + 40 });
    // Aujourd'hui montre « hier soir ».
    expect((await habitBoard(db.pool, today)).find((h) => h.habit.id === screen)!.measured).toEqual({ day: yesterday, value: 1455 });
    // On l'efface aussi.
    await setHabitMeasure(db.pool, screen, { day: addDays(today, -2), value: null }, "owner", today);
  });

  it("refuse ce qui ne se note pas", async () => {
    const plain = await createHabit(db.pool, { name: "Coche fictive", frequency: "daily" }, "owner");
    await expect(setHabitMeasure(db.pool, plain, { day: today, value: 3 }, "owner", today)).rejects.toThrow(/se coche/);
    await expect(setHabitMeasure(db.pool, reading, { day: addDays(today, 1), value: 3 }, "owner", today)).rejects.toThrow(/derniers jours/);
    await expect(setHabitMeasure(db.pool, reading, { day: addDays(today, -61), value: 3 }, "owner", today)).rejects.toThrow(
      /derniers jours/,
    );
    await expect(setHabitMeasure(db.pool, reading, { day: today, time: "23:00" }, "owner", today)).rejects.toThrow(/nombre/);
    await expect(setHabitMeasure(db.pool, screen, { day: today, value: 1400 }, "owner", today)).rejects.toThrow(/heure/);
    await expect(setHabitMeasure(db.pool, reading, { day: today, value: -1 }, "owner", today)).rejects.toThrow();
  });

  it("les minutes d'Apple Santé ne se lisent qu'avec le trousseau, et la lecture est notée", async () => {
    meditation = await createHabit(
      db.pool,
      { name: "Méditation fictive", frequency: "daily", measure: { kind: "minutes", target: 5, source: "apple_sante" } },
      "owner",
    );
    await saveDailyMetrics(db.pool, keyring, [
      { kind: "mindful", day: today, value: 6 },
      { kind: "mindful", day: yesterday, value: 3 },
    ]);
    await expect(setHabitMeasure(db.pool, meditation, { day: today, value: 5 }, "owner", today)).rejects.toThrow(/Apple Santé/);
    const audited = async () => (await listAudit(db.pool, { limit: 200 })).filter((a) => a.action === "health.record_viewed").length;
    const before = await audited();

    // Sans reconfirmation : aucune minute, des jours « mesure absente », et rien de lu.
    const locked = (await habitHistoryViews(db.pool, today))["14j"].find((r) => r.habit.id === meditation)!;
    expect(locked.cells.at(-1)!.state).toBe("absent");
    expect(locked.stats.measured).toBe(0);
    expect(await audited()).toBe(before);
    // Aujourd'hui ne montre jamais ces minutes.
    expect((await habitBoard(db.pool, today)).find((h) => h.habit.id === meditation)!.measured).toBeNull();

    // Avec : la cible configurée (5 min) décide, pas dix minutes.
    const open = (await habitHistoryViews(db.pool, today, { keyring }))["14j"].find((r) => r.habit.id === meditation)!;
    expect(open.cells.at(-1)).toMatchObject({ state: "done", value: 6 });
    expect(open.cells.at(-2)).toMatchObject({ state: "partial", value: 3 });
    expect(await audited()).toBe(before + 1);
    const last = (await listAudit(db.pool, { limit: 5 })).find((a) => a.action === "health.record_viewed")!;
    expect(JSON.stringify(last.details)).not.toMatch(/6|3/);
  });

  it("sans import iPhone, le dernier écran d'aujourd'hui reste « mesure absente »", async () => {
    const row = (await habitHistoryViews(db.pool, today))["14j"].find((r) => r.habit.id === screen)!;
    expect(row.cells.at(-1)!.state).toBe("absent");
    expect(await db.pool.query(`SELECT DISTINCT source FROM habit_measures`)).toMatchObject({ rows: [{ source: "alex" }] });
  });

  it("le mois en cours et l'année se calculent sur les mêmes observations", async () => {
    const views = await habitHistoryViews(db.pool, today);
    const month = views.mois.find((r) => r.habit.id === reading)!;
    expect(month.cells.filter((c) => c.state === "upcoming")).toHaveLength(month.cells.length - Number(today.slice(8)));
    const year = views.annee.find((r) => r.habit.id === reading)!;
    expect(year.cells).toHaveLength(12);
    expect(year.cells.at(-1)!.value).not.toBeNull();
  });

  it("changer la mesure garde l'habitude ; ne rien dire la garde aussi", async () => {
    await updateHabit(db.pool, reading, { name: "Lecture fictive", measure: { kind: "pages", target: 20 } }, "owner");
    expect((await habitBoard(db.pool, today)).find((h) => h.habit.id === reading)!.habit.measure).toEqual({ kind: "pages", target: 20 });
    await updateHabit(db.pool, reading, { name: "Lecture fictive" }, "owner");
    expect((await habitBoard(db.pool, today)).find((h) => h.habit.id === reading)!.habit.measure).toEqual({ kind: "pages", target: 20 });
    await updateHabit(db.pool, reading, { name: "Lecture fictive", measure: null }, "owner");
    expect((await habitBoard(db.pool, today)).find((h) => h.habit.id === reading)!.habit.measure).toBeNull();
  });
});
