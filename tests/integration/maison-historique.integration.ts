import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { listAudit } from "@/lib/audit/audit";
import { replaceSnapshot } from "@/domains/home/entities";
import type { RawState } from "@/domains/home/format";
import {
  dailyReadings,
  historyUsage,
  hourlyReadings,
  lastDayRange,
  listTrackedSensors,
  MAX_TRACKED_SENSORS,
  recordReadings,
  setHistoryDays,
  stopTracking,
  trackSensor,
} from "@/domains/home/sensor-history";
import { createTestDatabase, type TestDatabase } from "../support/database";

/**
 * Historique des capteurs d'ambiance choisis (ADR 0059) : seuls les capteurs
 * suivis sont relevés, un relevé par tranche de 5 minutes, des trous quand le
 * capteur est indisponible, et un effacement à l'âge réglé. Maison fictive.
 */
let db: TestDatabase;
const sensor = (id: string, state: string, cls: string, unit: string, name: string): RawState => ({
  entity_id: `sensor.${id}`,
  state,
  attributes: { device_class: cls, unit_of_measurement: unit, friendly_name: name },
});
const house = (temperature = "20.5", co2 = "640"): RawState[] => [
  sensor("chambre_temperature", temperature, "temperature", "°C", "Température chambre"),
  sensor("chambre_co2", co2, "carbon_dioxide", "ppm", "CO2 chambre"),
  sensor("bureau_humidite", "48", "humidity", "%", "Humidité bureau"),
  sensor("prise_puissance", "120", "power", "W", "Prise bureau"),
  { entity_id: "binary_sensor.chambre_mouvement", state: "on", attributes: { device_class: "motion", friendly_name: "Mouvement chambre" } },
  { entity_id: "person.alex", state: "home", attributes: {} },
];
const areas = new Map([
  ["sensor.chambre_temperature", "Chambre"],
  ["sensor.chambre_co2", "Chambre"],
  ["sensor.bureau_humidite", "Bureau"],
]);
const sync = (states: RawState[]) => replaceSnapshot(db.pool, states, areas, "connector:test");
const count = async () => (await db.pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM home_sensor_readings`)).rows[0]!.n;

beforeAll(async () => {
  db = await createTestDatabase("maison_historique");
});

afterAll(async () => {
  await db?.drop();
});

describe("historique des capteurs de la maison", () => {
  it("ne relève rien tant qu'aucun capteur n'est choisi", async () => {
    await sync(house());
    expect(await count()).toBe(0);
    expect(await listTrackedSensors(db.pool)).toEqual([]);
  });

  it("refuse ce qui n'est pas un capteur d'ambiance", async () => {
    await expect(trackSensor(db.pool, { entityId: "sensor.prise_puissance" }, "owner")).rejects.toMatchObject({ code: "INVALID_INPUT" });
    await expect(trackSensor(db.pool, { entityId: "binary_sensor.chambre_mouvement" }, "owner")).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    await expect(trackSensor(db.pool, { entityId: "person.alex" }, "owner")).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(trackSensor(db.pool, { entityId: "sensor.inconnu" }, "owner")).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("relève les capteurs choisis, une fois par tranche de 5 minutes, avec leur pièce", async () => {
    await trackSensor(db.pool, { entityId: "sensor.chambre_temperature" }, "owner");
    await trackSensor(db.pool, { entityId: "sensor.chambre_co2" }, "owner");
    await sync(house());
    // Relire la maison tout de suite (après une action) ne double pas le relevé.
    await sync(house("20.9"));
    expect(await count()).toBe(2);
    const tracked = await listTrackedSensors(db.pool);
    expect(tracked.map((t) => [t.entityId, t.deviceClass, t.unit, t.room, t.readings, t.last?.value])).toEqual([
      ["sensor.chambre_co2", "carbon_dioxide", "ppm", "Chambre", 1, 640],
      ["sensor.chambre_temperature", "temperature", "°C", "Chambre", 1, 20.5],
    ]);
    // L'humidité du bureau, non choisie, n'a aucun relevé.
    expect((await db.pool.query(`SELECT 1 FROM home_sensor_readings WHERE entity_id = 'sensor.bureau_humidite'`)).rowCount).toBe(0);
  });

  it("laisse un trou quand le capteur est indisponible ou change d'unité, jamais un zéro", async () => {
    const t0 = new Date("2026-12-03T06:00:00Z");
    const at = (minutes: number) => new Date(t0.getTime() + minutes * 60_000);
    expect(await recordReadings(db.pool, house("19.0", "600"), at(0))).toMatchObject({ recorded: 2 });
    expect(await recordReadings(db.pool, house("unavailable", "unknown"), at(5))).toMatchObject({ recorded: 0 });
    // Le capteur annonce soudain des °F : rien n'est converti ni relevé.
    const fahrenheit = house("66.2", "620").map((s) =>
      s.entity_id === "sensor.chambre_temperature" ? { ...s, attributes: { ...s.attributes, unit_of_measurement: "°F" } } : s,
    );
    expect(await recordReadings(db.pool, fahrenheit, at(10))).toMatchObject({ recorded: 1 });
    expect(await recordReadings(db.pool, house("21.0", "700"), at(15))).toMatchObject({ recorded: 2 });
    const day = await dailyReadings(db.pool, "sensor.chambre_temperature", "2026-12-03", "2026-12-03");
    expect(day).toEqual([{ day: "2026-12-03", mean: 20, min: 19, max: 21, readings: 2 }]);
    expect(await lastDayRange(db.pool, "sensor.chambre_co2", at(20))).toEqual({ min: 600, max: 700, readings: 3 });
    // Un jour sans relevé n'existe pas dans la série.
    expect(await dailyReadings(db.pool, "sensor.chambre_temperature", "2026-12-01", "2026-12-02")).toEqual([]);
  });

  it("range un relevé de 23 h 30 UTC au lendemain à Bruxelles", async () => {
    await recordReadings(db.pool, house("18.0"), new Date("2026-12-05T23:30:00Z"));
    expect((await dailyReadings(db.pool, "sensor.chambre_temperature", "2026-12-06", "2026-12-06")).map((d) => d.day)).toEqual([
      "2026-12-06",
    ]);
  });

  it("efface ce qui dépasse la durée de garde, réglable de 7 à 730 jours", async () => {
    await expect(setHistoryDays(db.pool, { days: 3 }, "owner")).rejects.toThrow();
    await setHistoryDays(db.pool, { days: 7 }, "owner");
    const before = await count();
    // Dix jours après les relevés du 3 et du 5 décembre : ils ont plus de 7 jours.
    const result = await recordReadings(db.pool, house(), new Date("2026-12-15T12:00:00Z"));
    expect(result.purged).toBeGreaterThanOrEqual(6);
    expect(await dailyReadings(db.pool, "sensor.chambre_temperature", "2026-12-03", "2026-12-06")).toEqual([]);
    expect(await count()).toBeLessThan(before);
    expect((await historyUsage(db.pool)).days).toBe(7);
  });

  it("un capteur arrêté garde son historique et ne reprend pas seul ; effacé, il ne laisse rien", async () => {
    await stopTracking(db.pool, { entityId: "sensor.chambre_co2", erase: false }, "owner");
    const kept = (await listTrackedSensors(db.pool)).find((t) => t.entityId === "sensor.chambre_co2")!;
    expect(kept.stoppedAt).not.toBeNull();
    await recordReadings(db.pool, house("20", "900"), new Date("2026-12-15T12:30:00Z"));
    expect((await listTrackedSensors(db.pool)).find((t) => t.entityId === "sensor.chambre_co2")!.readings).toBe(kept.readings);
    // Un capteur qui disparaît un moment de Home Assistant reste choisi, avec son historique.
    await sync(house().filter((s) => s.entity_id !== "sensor.chambre_temperature"));
    expect((await listTrackedSensors(db.pool)).map((t) => t.entityId)).toContain("sensor.chambre_temperature");

    await stopTracking(db.pool, { entityId: "sensor.chambre_co2", erase: true }, "owner");
    expect((await db.pool.query(`SELECT 1 FROM home_sensor_readings WHERE entity_id = 'sensor.chambre_co2'`)).rowCount).toBe(0);
    expect((await listTrackedSensors(db.pool)).map((t) => t.entityId)).toEqual(["sensor.chambre_temperature"]);
    await expect(stopTracking(db.pool, { entityId: "sensor.chambre_co2", erase: true }, "owner")).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    expect(JSON.stringify(await listAudit(db.pool, { limit: 5 }))).toContain("home.sensor_history_erased");
  });

  it("ne dit ni capteur, ni pièce, ni valeur dans les événements, et borne le nombre de capteurs suivis", async () => {
    const events = JSON.stringify((await db.pool.query(`SELECT payload FROM events WHERE type = 'home.sensor_history_changed'`)).rows);
    for (const word of ["chambre", "Chambre", "640", "20.5"]) expect(events).not.toContain(word);
    const many: RawState[] = Array.from({ length: MAX_TRACKED_SENSORS + 1 }, (_, i) =>
      sensor(`piece_${i}_temperature`, "20", "temperature", "°C", `Température ${i}`),
    );
    await sync(many);
    for (let i = 0; i < MAX_TRACKED_SENSORS - 1; i++) await trackSensor(db.pool, { entityId: `sensor.piece_${i}_temperature` }, "owner");
    await expect(trackSensor(db.pool, { entityId: `sensor.piece_${MAX_TRACKED_SENSORS}_temperature` }, "owner")).rejects.toMatchObject({
      code: "INVALID_INPUT",
    });
  });

  it("résume chaque heure des dernières 24 heures et laisse absente une heure sans relevé", async () => {
    const id = "sensor.chambre_temperature";
    const now = new Date("2026-11-20T12:30:00Z");
    await db.pool.query(`DELETE FROM home_sensor_readings WHERE entity_id = $1`, [id]);
    await db.pool.query(
      `INSERT INTO home_sensor_readings (entity_id, measured_at, value) VALUES
         ($1, '2026-11-20T10:05:00Z', 19), ($1, '2026-11-20T10:35:00Z', 21),
         ($1, '2026-11-20T12:10:00Z', 20.5),
         ($1, '2026-11-19T12:10:00Z', 30), ($1, '2026-11-20T12:45:00Z', 40)`,
      [id],
    );
    const hours = await hourlyReadings(db.pool, id, now);
    // 11 h n'a aucun relevé : l'heure est absente. La veille à 12 h 10 (plus de 24 h) et 12 h 45 (futur) ne comptent pas.
    expect(hours.map((h) => [h.hour.toISOString(), h.mean, h.min, h.max, h.readings])).toEqual([
      ["2026-11-20T10:00:00.000Z", 20, 19, 21, 2],
      ["2026-11-20T12:00:00.000Z", 20.5, 20.5, 20.5, 1],
    ]);
    expect(await hourlyReadings(db.pool, "sensor.bureau_humidite", now)).toEqual([]);
  });
});
