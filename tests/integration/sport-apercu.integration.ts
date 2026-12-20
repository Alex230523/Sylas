import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { generateKey, parseKeyring } from "@/lib/crypto/field-encryption";
import { localDate } from "@/lib/time";
import { getAction } from "@/actions/registry";
import { createObject, removeObject } from "@/domains/inventory/objects";
import { ingestHealthExport } from "@/domains/sport/apple-health";
import {
  addMaintenance,
  equipmentForObject,
  inventoryChoices,
  linkEquipmentInventory,
  listEquipment,
  retireEquipment,
  saveEquipment,
} from "@/domains/sport/equipment";
import { overview } from "@/domains/sport/overview";
import { sectionData } from "@/domains/sport/sections";
import { listWorkouts, workoutFacts } from "@/domains/sport/workouts";
import { createTestDatabase, type TestDatabase } from "../support/database";

/**
 * Plan unique 39 : aperçu du sport, même activité reçue d'Apple Santé et de
 * Garmin, données absentes, matériel relié à l'inventaire et retiré. Données FICTIVES.
 */
let db: TestDatabase;
const keyring = parseKeyring(`test:${generateKey()}`);
const today = localDate();

const hae = (date: Date) => `${date.toISOString().slice(0, 19).replace("T", " ")} +0000`;
const workout = (id: string, name: string, start: Date, minutes: number, extra: Record<string, unknown> = {}) => ({
  id,
  name,
  start: hae(start),
  end: hae(new Date(start.getTime() + minutes * 60_000)),
  duration: minutes * 60,
  ...extra,
});
const body = (workouts: unknown[]) => ({ data: { workouts, metrics: [] } });
// Hier matin, pour rester dans les périodes de 7 jours.
const start = new Date(`${today}T06:30:00Z`);
start.setUTCDate(start.getUTCDate() - 1);

beforeAll(async () => {
  db = await createTestDatabase("sport_apercu");
});

afterAll(async () => {
  await db?.drop();
});

describe("Apple Santé et Garmin : la même activité", () => {
  it("deux enregistrements (Garmin Connect et iPhone) ne font qu'une séance, complétée sans rien écraser ; un nouvel envoi ne la recrée pas", async () => {
    const garmin = workout("GARMIN-RUN-1", "Running", start, 50, { distance: { qty: 10.2, units: "km" }, location: "Outdoor" });
    const iphone = workout("IPHONE-RUN-1", "Outdoor Run", new Date(start.getTime() + 2 * 60_000), 48, {
      elevationUp: { qty: 85, units: "m" },
      heartRate: { avg: { qty: 151, units: "count/min" }, max: { qty: 174, units: "count/min" } },
    });
    const first = await ingestHealthExport(db.pool, keyring, body([garmin, iphone]));
    expect(first.workouts).toEqual({ created: 1, updated: 0, merged: 0, duplicates: 1 });
    expect(first.message).toContain("1 en double (comptée(s) une fois)");

    const runs = await listWorkouts(db.pool, { sport: "running" });
    expect(runs).toHaveLength(1);
    // Les mesures de l'autre source complètent celles qui manquaient ; la distance de Garmin reste.
    expect(runs[0]).toMatchObject({ distanceM: 10_200, elevationGainM: 85, avgHr: 151, durationSeconds: 3000 });

    // Le même envoi, puis l'iPhone seul : rien de nouveau.
    expect((await ingestHealthExport(db.pool, keyring, body([garmin, iphone]))).workouts).toEqual({
      created: 0,
      updated: 0,
      merged: 0,
      duplicates: 0,
    });
    expect((await ingestHealthExport(db.pool, keyring, body([iphone]))).workouts.created).toBe(0);
    expect(await listWorkouts(db.pool, { sport: "running" })).toHaveLength(1);

    // L'aperçu la compte une seule fois.
    const facts = await workoutFacts(db.pool);
    const o = overview(facts, 7, today, []);
    expect(o.bySection.course).toMatchObject({ sessions: 1, distanceM: 10_200, elevationM: 85 });
  });

  it("deux sports différents au même moment restent deux séances", async () => {
    const swim = workout("GARMIN-SWIM-1", "Pool Swim", new Date(start.getTime() + 4 * 3_600_000), 30);
    const bike = workout("IPHONE-BIKE-1", "Indoor Cycling", new Date(start.getTime() + 4 * 3_600_000 + 60_000), 30);
    expect((await ingestHealthExport(db.pool, keyring, body([swim, bike]))).workouts).toMatchObject({ created: 2, duplicates: 0 });
  });
});

describe("aperçu et sections", () => {
  it("données absentes : une séance sans distance ni dénivelé ne compte pas zéro ; une section vide le dit", async () => {
    const yoga = workout("YOGA-1", "Yoga", new Date(start.getTime() + 8 * 3_600_000), 25);
    await ingestHealthExport(db.pool, keyring, body([yoga]));
    const salle = await sectionData(db.pool, "salle", 7, today);
    expect(salle.overview.current).toMatchObject({ sessions: 1, distanceM: null, elevationM: null });
    expect(salle.workouts.map((w) => w.sport)).toEqual(["yoga"]);
    // Prévu : aucun jour réglé → zéro prévu, la séance est « hors plan ».
    expect(salle.overview.plan).toMatchObject({ planned: 0, extra: 1 });
    const trek = await sectionData(db.pool, "trek", 90, today);
    expect(trek.overview.current.sessions).toBe(0);
    expect(trek.workouts).toEqual([]);
    const autres = await sectionData(db.pool, "autres", 28, today);
    expect(autres.workouts.map((w) => w.sport).sort()).toEqual(["cycling", "swimming"]);
  });
});

describe("matériel et inventaire", () => {
  it("relié par l'identifiant de l'objet, sans le recopier ; un objet n'a qu'un matériel ; retiré, il garde ses kilomètres", async () => {
    const shoesObject = await createObject(db.pool, { name: "Chaussures de trail fictives", category: "sport" }, "owner");
    const otherObject = await createObject(db.pool, { name: "Vélo de route fictif", category: "sport" }, "owner");
    const objectsBefore = (await db.pool.query(`SELECT count(*)::int AS n FROM inventory_objects`)).rows[0].n;
    const shoes = await saveEquipment(
      db.pool,
      null,
      { kind: "shoes", name: "Trail du dimanche", initialKm: 120, isDefault: true },
      "owner",
    );
    const spare = await saveEquipment(db.pool, null, { kind: "shoes", name: "Paire de rechange" }, "owner");

    expect((await inventoryChoices(db.pool)).map((c) => c.itemId)).toContain(shoesObject);
    await linkEquipmentInventory(db.pool, { id: shoes, inventoryItemId: shoesObject }, "owner");
    await expect(linkEquipmentInventory(db.pool, { id: spare, inventoryItemId: shoesObject }, "owner")).rejects.toThrow(/déjà relié/);
    await expect(linkEquipmentInventory(db.pool, { id: spare, inventoryItemId: shoes }, "owner")).rejects.toThrow(/objet de l'inventaire/);
    expect((await inventoryChoices(db.pool)).map((c) => c.itemId)).not.toContain(shoesObject);
    // Aucun objet n'a été créé ni recopié.
    expect((await db.pool.query(`SELECT count(*)::int AS n FROM inventory_objects`)).rows[0].n).toBe(objectsBefore);

    await addMaintenance(db.pool, { equipmentId: shoes, label: "Changer les lacets", intervalKm: 300, lastDoneOn: today }, "owner");
    const [linked] = (await listEquipment(db.pool)).filter((e) => e.id === shoes);
    expect(linked!.inventory).toEqual({ itemId: shoesObject, title: "Chaussures de trail fictives", archived: false });
    const km = linked!.km;
    expect(km).toBeGreaterThanOrEqual(120);
    expect((await equipmentForObject(db.pool, shoesObject))!.id).toBe(shoes);

    // L'objet quitte l'inventaire : le lien et le kilométrage restent ; on ne relie plus un objet retiré.
    await removeObject(db.pool, shoesObject, "owner");
    const afterRemoval = (await listEquipment(db.pool)).find((e) => e.id === shoes)!;
    expect(afterRemoval).toMatchObject({ km, inventory: { itemId: shoesObject, archived: true } });
    expect(afterRemoval.maintenance).toHaveLength(1);
    await expect(linkEquipmentInventory(db.pool, { id: spare, inventoryItemId: shoesObject }, "owner")).rejects.toThrow(
      /retiré de l'inventaire/,
    );

    // Le matériel retiré garde ses kilomètres et son lien, et libère l'objet pour un autre matériel.
    await retireEquipment(db.pool, shoes, "owner");
    expect((await listEquipment(db.pool)).some((e) => e.id === shoes)).toBe(false);
    const retired = (await listEquipment(db.pool, { includeRetired: true })).find((e) => e.id === shoes)!;
    expect(retired).toMatchObject({ km, retiredAt: expect.any(Date), inventory: { itemId: shoesObject } });
    await linkEquipmentInventory(db.pool, { id: spare, inventoryItemId: otherObject }, "owner");
    await linkEquipmentInventory(db.pool, { id: spare, inventoryItemId: null }, "owner");
    expect((await listEquipment(db.pool)).find((e) => e.id === spare)!.inventory).toBeNull();
  });

  it("l'action de liaison est permise à un agent seulement avec validation", () => {
    expect(getAction("sport.equipment.link")).toMatchObject({ module: "sport", agents: "validation" });
  });
});

describe("Santé verrouillée", () => {
  it("l'aperçu du sport se calcule sans le trousseau : il ne lit aucune mesure de santé", async () => {
    await ingestHealthExport(db.pool, keyring, {
      data: { workouts: [], metrics: [{ name: "weight_&_body_mass", units: "kg", data: [{ date: hae(start), qty: 78.4 }] }] },
    });
    // sectionData ne reçoit pas de trousseau : la pesée reste chiffrée, l'aperçu n'en dit rien.
    const data = await sectionData(db.pool, "course", 7, today);
    expect(JSON.stringify(data)).not.toContain("78.4");
    const stored = (await db.pool.query(`SELECT * FROM health_metrics`)).rows;
    expect(JSON.stringify(stored)).not.toContain("78.4");
  });
});
