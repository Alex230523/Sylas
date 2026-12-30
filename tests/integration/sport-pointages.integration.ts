import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { listEvents } from "@/lib/events/events";
import { localDate, zonedTimeToInstant } from "@/lib/time";
import { confirmWorkout, getWorkout, recordArrival, rotationState, visitEstimates } from "@/domains/sport/workouts";
import { createTestDatabase, type TestDatabase } from "../support/database";

/**
 * Passages à la salle (demande d'Alex du 30/12/2026), contre une vraie base : l'automatisation de l'iPhone
 * prévient SYLAS à chaque ouverture de l'application de la salle ; la première ouvre la séance, les suivantes
 * donnent une durée estimée. Lieux fictifs.
 */
let db: TestDatabase;
const today = localDate();
const start = zonedTimeToInstant(today, "09:00");
const after = (minutes: number) => new Date(start.getTime() + minutes * 60_000);
let id = "";

beforeAll(async () => {
  db = await createTestDatabase("sport_pointages");
});
afterAll(async () => {
  await db?.drop();
});

describe("passages pendant une visite", () => {
  it("le premier passage ouvre la séance : un passage, pas de durée", async () => {
    const first = await recordArrival(db.pool, { lieu: "Salle Exemple" }, "owner", { now: start });
    id = first.workout.id;
    expect(first).toMatchObject({ created: true, checkins: 1, estimate: null });
  });

  it("le même déclenchement reçu deux fois ne compte qu'une fois", async () => {
    const twice = await recordArrival(db.pool, {}, "owner", { now: after(1) });
    expect(twice).toMatchObject({ created: false, checkins: 1, estimate: null, workout: { id } });
  });

  it("chaque passage suivant resserre l'estimation, sur la même séance", async () => {
    const second = await recordArrival(db.pool, {}, "owner", { now: after(40) });
    expect(second).toMatchObject({ created: false, checkins: 2, workout: { id }, estimate: { minutes: 60, marginMinutes: 20 } });
    await recordArrival(db.pool, {}, "owner", { now: after(60) });
    const fourth = await recordArrival(db.pool, {}, "owner", { now: after(90) });
    expect(fourth).toMatchObject({ checkins: 4, estimate: { checkins: 4, minutes: 105, marginMinutes: 15 } });
    expect((await rotationState(db.pool, today)).pending.map((w) => w.id)).toEqual([id]);
  });

  it("une longue séance pointée régulièrement reste une seule séance, au-delà de 3 heures après l'arrivée", async () => {
    await recordArrival(db.pool, {}, "owner", { now: after(170) });
    const late = await recordArrival(db.pool, {}, "owner", { now: after(200) });
    expect(late).toMatchObject({ created: false, workout: { id }, checkins: 6 });
  });

  it("la page lit les estimations de plusieurs séances d'un coup ; une séance sans passage n'y est pas", async () => {
    const visits = await visitEstimates(db.pool, [id, "11111111-1111-4111-8111-111111111111"]);
    expect([...visits.keys()]).toEqual([id]);
    expect(visits.get(id)).toMatchObject({ checkins: 6 });
    expect((await visitEstimates(db.pool, [])).size).toBe(0);
  });

  it("confirmer avec la durée estimée l'écrit dans la séance", async () => {
    const minutes = (await visitEstimates(db.pool, [id])).get(id)!.estimate!.minutes;
    await confirmWorkout(db.pool, id, { durationMinutes: minutes }, "owner");
    expect(await getWorkout(db.pool, id)).toMatchObject({ status: "done", durationSeconds: minutes * 60 });
  });

  it("une séance déjà faite ne reçoit plus de passage", async () => {
    const again = await recordArrival(db.pool, {}, "owner", { now: after(210) });
    expect(again).toMatchObject({ created: false, workout: { id }, checkins: 6 });
  });

  it("les événements ne portent ni heure ni lieu", async () => {
    const events = (await listEvents(db.pool, { limit: 50 })).filter((e) => e.type === "sport.checkin_noted");
    expect(events.length).toBe(5);
    expect(events.every((e) => JSON.stringify(e.payload) === "{}")).toBe(true);
  });

  it("les passages partent avec la séance (clé étrangère en cascade)", async () => {
    const rule = await db.pool.query<{ confdeltype: string }>(
      "SELECT confdeltype FROM pg_constraint WHERE conrelid = 'workout_checkins'::regclass AND contype = 'f'",
    );
    expect(rule.rows).toEqual([{ confdeltype: "c" }]);
  });
});
