import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addDays, localDate } from "@/lib/time";
import { nextTrek } from "@/domains/sport/next-trek";
import { setTaskStatus } from "@/domains/tasks/tasks";
import { addChecklist, createTrip, getTrip, tripChecklist, updateTrip } from "@/domains/travel/trips";
import { createManualWorkout } from "@/domains/sport/workouts";
import { createTestDatabase, type TestDatabase } from "../support/database";

/**
 * Un trek à venir est un voyage marqué « trek » (31/12/2026) : sa checklist reçoit une liste de sac, et
 * Sport › Treks lit sa préparation. Voyages et lieux FICTIFS.
 */
let db: TestDatabase;
const today = localDate();
const day = (n: number) => addDays(today, n);
let trek = "";

beforeAll(async () => {
  db = await createTestDatabase("sport_prochain_trek");
});
afterAll(async () => {
  await db?.drop();
});

describe("un voyage qui est un trek", () => {
  it("sans trek à venir, Sport n'a rien à montrer ; un voyage ordinaire ne compte pas", async () => {
    await createTrip(db.pool, { title: "Week-end fictif", startsOn: day(10), endsOn: day(12), checklist: true }, "owner");
    expect(await nextTrek(db.pool, today)).toBeNull();
  });

  it("créé comme trek avec sa checklist : les lignes type, plus la liste de sac", async () => {
    trek = await createTrip(
      db.pool,
      { title: "GR fictif", destination: "Massif Exemple", startsOn: day(30), endsOn: day(36), checklist: true, trek: true },
      "owner",
    );
    expect((await getTrip(db.pool, trek))!.trek).toBe(true);
    const titles = (await tripChecklist(db.pool, trek)).map((t) => t.title);
    expect(titles).toContain("Faire le sac — GR fictif");
    expect(titles.filter((t) => t.startsWith("Sac : "))).toHaveLength(8);
    // Rejouée : rien n'est doublé.
    expect(await addChecklist(db.pool, trek, "owner")).toBe(0);
  });

  it("Sport lit le prochain trek : dates, préparation, sac, entraînement", async () => {
    await createManualWorkout(db.pool, { sport: "hiking", day: day(-7), time: "09:00", durationMinutes: 240, distanceKm: 16 }, "owner");
    await createManualWorkout(db.pool, { sport: "hiking", day: day(-3), time: "09:00", durationMinutes: 90, distanceKm: 6 }, "owner");
    await createManualWorkout(db.pool, { sport: "running", day: day(-2), time: "07:00", durationMinutes: 70, distanceKm: 13 }, "owner");
    await createManualWorkout(db.pool, { sport: "hiking", day: day(-90), time: "09:00", durationMinutes: 300, distanceKm: 22 }, "owner");
    const pack = (await tripChecklist(db.pool, trek)).filter((t) => t.title.startsWith("Sac : "));
    await setTaskStatus(db.pool, pack[0]!.id, "done", "owner");
    const next = (await nextTrek(db.pool, today))!;
    expect(next).toMatchObject({ tripId: trek, title: "GR fictif", destination: "Massif Exemple", days: 7, daysLeft: 30 });
    expect(next.preparation).toEqual({ done: 1, total: 14 });
    expect(next.pack).toMatchObject({ done: 1, total: 8 });
    expect(next.pack!.open).toHaveLength(7);
    expect(next.pack!.open.every((line) => !line.startsWith("Sac") && !line.includes("GR fictif"))).toBe(true);
    // La randonnée de 16 km et la course de 13 km comptent ; celle de 6 km et celle d'il y a trois mois, non.
    expect(next.training).toEqual({ longOutings: 2, longestHikeKm: 16, hikes: 2 });
  });

  it("le drapeau se pose et s'enlève sur un voyage existant ; passé, un trek ne s'affiche plus", async () => {
    expect(await updateTrip(db.pool, trek, { trek: false }, "owner")).toEqual(["trek"]);
    expect(await nextTrek(db.pool, today)).toBeNull();
    await updateTrip(db.pool, trek, { trek: true }, "owner");
    expect((await nextTrek(db.pool, today))?.tripId).toBe(trek);
    expect(await nextTrek(db.pool, day(60))).toBeNull();
  });

  it("un trek sans dates reste une idée : affiché, sans compte à rebours ni checklist", async () => {
    await updateTrip(db.pool, trek, { trek: false }, "owner");
    const idea = await createTrip(db.pool, { title: "Trek rêvé fictif", trek: true }, "owner");
    expect(await nextTrek(db.pool, today)).toMatchObject({ tripId: idea, days: null, daysLeft: null, preparation: null, pack: null });
  });
});
