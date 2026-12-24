import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { replaceSnapshot } from "@/domains/home/entities";
import type { RawState } from "@/domains/home/format";
import { recordReadings, trackSensor } from "@/domains/home/sensor-history";
import type { SleepValue } from "@/domains/health/measures";
import { getSleepEnvironment, saveSleepEnvironment, sleepEnvironmentReport } from "@/domains/health/sleep-environment";
import { createTestDatabase, type TestDatabase } from "../support/database";

/**
 * Nuits et air de la chambre (ADR 0060) : coupé par défaut, seulement des
 * capteurs déjà historisés, des nuits avec leurs heures, assez de relevés.
 * Maison et nuits fictives.
 */
let db: TestDatabase;
const TEMP = "sensor.chambre_temperature";
const CO2 = "sensor.chambre_co2";
const states = (temperature: string, co2: string): RawState[] => [
  {
    entity_id: TEMP,
    state: temperature,
    attributes: { device_class: "temperature", unit_of_measurement: "°C", friendly_name: "Température chambre" },
  },
  { entity_id: CO2, state: co2, attributes: { device_class: "carbon_dioxide", unit_of_measurement: "ppm", friendly_name: "CO2 chambre" } },
  {
    entity_id: "sensor.bureau_humidite",
    state: "45",
    attributes: { device_class: "humidity", unit_of_measurement: "%", friendly_name: "Humidité bureau" },
  },
];
const night = (day: string, start: string | null, end: string | null, asleepHours = 7): { day: string; value: SleepValue } => ({
  day,
  value: { asleepHours, inBedHours: null, deepHours: null, remHours: null, coreHours: null, awakeHours: null, start, end },
});

beforeAll(async () => {
  db = await createTestDatabase("nuits_chambre");
  await replaceSnapshot(db.pool, states("19", "600"), new Map(), "connector:test");
  await trackSensor(db.pool, { entityId: TEMP }, "owner");
  await trackSensor(db.pool, { entityId: CO2 }, "owner");
  // Nuit du 2 au 3 décembre, de 22 h à 6 h UTC : un relevé toutes les 5 minutes, la température monte d'un degré à mi-nuit.
  const start = new Date("2026-12-02T22:00:00Z").getTime();
  for (let i = 0; i <= 96; i++) await recordReadings(db.pool, states(i < 48 ? "18" : "19", "800"), new Date(start + i * 300_000));
  // Nuit du 3 au 4 : le capteur n'a répondu qu'une heure sur huit.
  const second = new Date("2026-12-03T22:00:00Z").getTime();
  for (let i = 0; i < 12; i++) await recordReadings(db.pool, states("20", "900"), new Date(second + i * 300_000));
  // En journée, hors de toute nuit : ne doit jamais entrer dans une nuit.
  await recordReadings(db.pool, states("30", "2000"), new Date("2026-12-03T12:00:00Z"));
});

afterAll(async () => {
  await db?.drop();
});

describe("nuits et air de la chambre", () => {
  it("est coupé par défaut et ne s'active qu'avec des capteurs déjà historisés", async () => {
    expect(await getSleepEnvironment(db.pool)).toEqual({ enabled: false, entityIds: [] });
    await expect(saveSleepEnvironment(db.pool, { enabled: true, entityIds: [] }, "owner")).rejects.toMatchObject({ code: "INVALID_INPUT" });
    // Un capteur connu de la maison mais non historisé, et un identifiant qui n'est pas un capteur.
    await expect(saveSleepEnvironment(db.pool, { enabled: true, entityIds: ["sensor.bureau_humidite"] }, "owner")).rejects.toMatchObject({
      code: "INVALID_INPUT",
    });
    await expect(
      saveSleepEnvironment(db.pool, { enabled: true, entityIds: ["binary_sensor.chambre_mouvement"] }, "owner"),
    ).rejects.toThrow();
    await saveSleepEnvironment(db.pool, { enabled: true, entityIds: [TEMP, CO2, TEMP] }, "owner");
    expect(await getSleepEnvironment(db.pool)).toEqual({ enabled: true, entityIds: [TEMP, CO2] });
  });

  it("ne garde que les relevés entre le coucher et le réveil, et dit combien", async () => {
    const report = await sleepEnvironmentReport(
      db.pool,
      [night("2026-12-03", "2026-12-02T22:00:00.000Z", "2026-12-03T06:00:00.000Z", 7.5)],
      [TEMP, CO2],
    );
    expect(report.withoutWindow).toBe(0);
    expect(report.nights).toHaveLength(1);
    const [only] = report.nights;
    expect(only!.asleepHours).toBe(7.5);
    expect(only!.sensors[TEMP]).toMatchObject({ min: 18, max: 19, readings: 97, expected: 96 });
    expect(only!.sensors[TEMP]!.mean).toBeCloseTo(18.5, 1);
    // Le relevé de midi (2 000 ppm) n'est pas dans la nuit.
    expect(only!.sensors[CO2]).toMatchObject({ mean: 800, min: 800, max: 800 });
  });

  it("écarte une nuit sans heures, une fenêtre absurde, et une nuit trop peu relevée, en les comptant", async () => {
    const report = await sleepEnvironmentReport(
      db.pool,
      [
        night("2026-12-03", "2026-12-02T22:00:00.000Z", "2026-12-03T06:00:00.000Z"),
        // Apple Santé n'a pas donné les heures : elles ne sont pas inventées.
        night("2026-12-02", null, null),
        night("2026-12-01", "2026-12-01T06:00:00.000Z", "2026-11-30T22:00:00.000Z"),
        night("2026-11-30", "2026-11-28T22:00:00.000Z", "2026-11-30T06:00:00.000Z"),
        // Une heure de relevés sur huit : pas assez pour parler de la nuit.
        night("2026-12-04", "2026-12-03T22:00:00.000Z", "2026-12-04T06:00:00.000Z"),
        // Des heures, mais aucun relevé.
        night("2026-12-10", "2026-12-09T22:00:00.000Z", "2026-12-10T06:00:00.000Z"),
      ],
      [TEMP, CO2],
    );
    expect(report.nights.map((n) => n.day)).toEqual(["2026-12-03"]);
    expect(report.withoutWindow).toBe(3);
    expect(report.withoutReadings).toBe(2);
  });

  it("se coupe en gardant le choix des capteurs, sans rien dire d'eux dans les événements", async () => {
    await saveSleepEnvironment(db.pool, { enabled: false, entityIds: [TEMP] }, "owner");
    expect(await getSleepEnvironment(db.pool)).toEqual({ enabled: false, entityIds: [TEMP] });
    const events = JSON.stringify((await db.pool.query(`SELECT payload FROM events WHERE type = 'health.record_changed'`)).rows);
    expect(events).toContain("sleep_environment");
    expect(events).not.toContain("chambre");
    // Aucun résultat n'est stocké : la table ne porte que le réglage.
    const columns = (
      await db.pool.query<{ column_name: string }>(
        `SELECT column_name FROM information_schema.columns WHERE table_name = 'health_sleep_environment' ORDER BY 1`,
      )
    ).rows.map((r) => r.column_name);
    expect(columns).toEqual(["enabled", "entity_ids", "id", "updated_at"]);
  });
});
