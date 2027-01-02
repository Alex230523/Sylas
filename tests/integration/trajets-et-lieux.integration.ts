import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runAction } from "@/actions/run";
import { commuteHabits } from "@/domains/calendar/commute-format";
import { listCommutes, listPlaces, recordPlaceSignal } from "@/domains/calendar/places";
import { authenticateCaptureToken, createCaptureToken } from "@/domains/tasks/capture";
import { createTestDatabase, type TestDatabase } from "../support/database";

/** Trajets et lieux (ADR 0085), contre une vraie base : les lieux, les signaux de l'iPhone et les trajets mesurés. */
let db: TestDatabase;
const owner = { kind: "owner" } as const;
const at = (hhmm: string, day = 4) => new Date(`2027-01-${String(day).padStart(2, "0")}T${hhmm}:00Z`);
const signal = (lieu: string, sens: "arrivee" | "depart", when: Date) => recordPlaceSignal(db.pool, { lieu, sens }, "owner", when);
let home = "";
let work = "";

beforeAll(async () => {
  db = await createTestDatabase("trajets_et_lieux");
  home = (await runAction(db.pool, owner, "calendar.place.create", { name: "Domicile (test)", kind: "home" })).id;
  work = (await runAction(db.pool, owner, "calendar.place.create", { name: "Bureau témoin", kind: "work", address: "1 rue de l'Exemple" }))
    .id;
});
afterAll(() => db?.drop());

describe("lieux fréquents", () => {
  it("se créent, se modifient sans perdre le reste, et refusent un nom en double", async () => {
    expect((await listPlaces(db.pool)).map((p) => [p.name, p.kind, p.address])).toEqual([
      ["Domicile (test)", "home", null],
      ["Bureau témoin", "work", "1 rue de l'Exemple"],
    ]);
    // Casse et accents ignorés : le Raccourci désigne un lieu par son nom.
    await expect(runAction(db.pool, owner, "calendar.place.create", { name: "bureau temoin" })).rejects.toMatchObject({ code: "CONFLICT" });
    await runAction(db.pool, owner, "calendar.place.update", { id: work, patch: { name: "Bureau (test)" } });
    expect((await listPlaces(db.pool))[1]).toMatchObject({ name: "Bureau (test)", kind: "work", address: "1 rue de l'Exemple" });
    await runAction(db.pool, owner, "calendar.place.update", { id: work, patch: { address: null } });
    expect((await listPlaces(db.pool))[1]).toMatchObject({ kind: "work", address: null });
    const events = await db.pool.query<{ payload: Record<string, unknown> }>(
      `SELECT payload FROM events WHERE type = 'calendar.place_changed' ORDER BY occurred_at DESC LIMIT 1`,
    );
    // L'événement dit ce qui a changé, jamais le nom ni l'adresse.
    expect(events.rows[0]!.payload).toEqual({ placeId: work, action: "updated" });
  });
});

describe("signaux de l'iPhone", () => {
  it("un départ puis une arrivée ailleurs font un trajet ; le nom suffit, sans accents ni majuscules", async () => {
    expect(await signal("domicile (TEST)", "depart", at("07:30"))).toEqual({ repeated: false, commute: null });
    const arrived = await signal(work, "arrivee", at("07:54"));
    expect(arrived.commute?.seconds).toBe(24 * 60);
    const [commute] = await listCommutes(db.pool);
    expect(commute).toMatchObject({ fromPlaceId: home, toPlaceId: work, seconds: 24 * 60, mode: null });
    expect(commute!.leftAt.toISOString()).toBe("2027-01-04T07:30:00.000Z");
  });

  it("le même signal répété ne compte qu'une fois, et ne refait pas le trajet", async () => {
    expect(await signal(work, "arrivee", at("07:55"))).toEqual({ repeated: true, commute: null });
    expect(await listCommutes(db.pool)).toHaveLength(1);
  });

  it("pas de trajet sans départ, pour un aller-retour au même lieu, au-delà de quatre heures ou sous une minute", async () => {
    // Arrivée sans départ avant elle (le dernier signal est une arrivée).
    expect((await signal(home, "arrivee", at("12:00"))).commute).toBeNull();
    // Parti et revenu au même lieu.
    await signal(home, "depart", at("12:10"));
    expect((await signal(home, "arrivee", at("12:20"))).commute).toBeNull();
    // Plus de quatre heures : il s'est passé autre chose entre les deux.
    await signal(home, "depart", at("13:00"));
    expect((await signal(work, "arrivee", at("17:30"))).commute).toBeNull();
    // Moins d'une minute : un faux départ.
    await signal(work, "depart", at("18:00"));
    expect((await signal(home, "arrivee", new Date(at("18:00").getTime() + 30_000))).commute).toBeNull();
    expect(await listCommutes(db.pool)).toHaveLength(1);
  });

  it("un lieu inconnu ou retiré est refusé", async () => {
    await expect(signal("Nulle part", "arrivee", at("19:00"))).rejects.toMatchObject({ code: "NOT_FOUND" });
    const gone = (await runAction(db.pool, owner, "calendar.place.create", { name: "Ancienne salle (test)", kind: "gym" })).id;
    await runAction(db.pool, owner, "calendar.place.archive", { id: gone });
    await expect(signal(gone, "arrivee", at("19:05"))).rejects.toMatchObject({ code: "NOT_FOUND" });
    // Le nom d'un lieu retiré redevient libre.
    await runAction(db.pool, owner, "calendar.place.create", { name: "Ancienne salle (test)", kind: "gym" });
  });

  it("le jeton « trajets » n'ouvre que sa portée", async () => {
    const { token } = await createCaptureToken(db.pool, { label: "iPhone (test)", scope: "trajets" }, "owner");
    expect(await authenticateCaptureToken(db.pool, token, "trajets")).not.toBeNull();
    expect(await authenticateCaptureToken(db.pool, token, "capture")).toBeNull();
    expect(await authenticateCaptureToken(db.pool, token, "sport")).toBeNull();
  });
});

describe("durées apprises", () => {
  it("trois trajets font une habitude ; le moyen choisi la sépare ; un trajet retiré ne compte plus", async () => {
    for (const [day, minutes] of [
      [5, 31],
      [6, 21],
    ] as const) {
      await signal(home, "depart", at("07:30", day));
      await signal(work, "arrivee", new Date(at("07:30", day).getTime() + minutes * 60_000));
    }
    const all = await listCommutes(db.pool);
    expect(all).toHaveLength(3);
    expect(commuteHabits(all)[0]).toMatchObject({ count: 3, usualSeconds: 24 * 60, fastestSeconds: 21 * 60, slowestSeconds: 31 * 60 });
    await runAction(db.pool, owner, "calendar.commute.set_mode", { id: all[0]!.id, mode: "bike" });
    expect(commuteHabits(await listCommutes(db.pool)).map((h) => [h.mode, h.count])).toEqual([
      ["bike", 1],
      [null, 2],
    ]);
    await runAction(db.pool, owner, "calendar.commute.remove", { id: all[0]!.id });
    expect(await listCommutes(db.pool)).toHaveLength(2);
    await expect(runAction(db.pool, owner, "calendar.commute.remove", { id: all[0]!.id })).rejects.toMatchObject({ code: "NOT_FOUND" });
    // Retirer un lieu cache ses trajets, sans les détruire.
    await runAction(db.pool, owner, "calendar.place.archive", { id: work });
    expect(await listCommutes(db.pool)).toHaveLength(0);
    expect((await db.pool.query(`SELECT 1 FROM commutes`)).rowCount).toBe(2);
  });
});
