import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { listAudit } from "@/lib/audit/audit";
import { generateKey, parseKeyring } from "@/lib/crypto/field-encryption";
import { eraseOriginObservations, listDevices, removeDevice, saveDevice } from "@/domains/health/devices";
import { readMetric } from "@/domains/health/metrics";
import { readObservations } from "@/domains/health/observations";
import { ingestHealthExport } from "@/domains/sport/apple-health";
import { createTestDatabase, type TestDatabase } from "../support/database";

/** Centre des appareils (lot B) : fiches chiffrées, et effacement des mesures d'une provenance. Appareils fictifs. */
let db: TestDatabase;
const keyring = parseKeyring(`test:${generateKey()}`);
const range = { from: "2026-11-01", to: "2026-12-31" };
const metric = (name: string, units: string, data: unknown[]) => ({ name, units, data });
const weighIn = (source: string, time: string, weight: number) => ({
  data: {
    metrics: [
      metric("weight_&_body_mass", "kg", [{ date: `2026-12-03 ${time} +0100`, qty: weight, source }]),
      metric("body_fat_percentage", "%", [{ date: `2026-12-03 ${time} +0100`, qty: 18.4, source }]),
    ],
  },
});

beforeAll(async () => {
  db = await createTestDatabase("appareils");
});

afterAll(async () => {
  await db?.drop();
});

describe("appareils de santé", () => {
  it("garde une fiche chiffrée, la modifie, la retire sans toucher aux mesures", async () => {
    await ingestHealthExport(db.pool, keyring, weighIn("Balance Exemple", "07:00:00", 72.4));
    const id = await saveDevice(
      db.pool,
      keyring,
      null,
      {
        alias: "Balance de la salle de bain",
        category: "scale",
        brand: "Marque Exemple",
        model: "Modèle 1",
        path: "apple_health",
        origin: "Balance Exemple",
        recurringCost: "aucun",
      },
      "owner",
    );
    const raw = JSON.stringify((await db.pool.query(`SELECT * FROM health_devices`)).rows);
    for (const secret of ["Balance", "Marque Exemple", "Modèle 1", "scale", "aucun"]) expect(raw).not.toContain(secret);
    await saveDevice(
      db.pool,
      keyring,
      id,
      { alias: "Balance", category: "scale", path: "apple_health", origin: "Balance Exemple", notes: "Posée sur le carrelage" },
      "owner",
    );
    expect(await listDevices(db.pool, keyring)).toMatchObject([{ id, alias: "Balance", brand: null, notes: "Posée sur le carrelage" }]);
    await expect(
      saveDevice(db.pool, keyring, crypto.randomUUID(), { alias: "X", category: "scale", path: "manual" }, "owner"),
    ).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    await removeDevice(db.pool, id, "owner");
    expect(await listDevices(db.pool, keyring)).toEqual([]);
    expect(await readObservations(db.pool, keyring, range)).toHaveLength(2);
    const events = JSON.stringify((await db.pool.query(`SELECT payload FROM events WHERE type = 'health.record_changed'`)).rows);
    expect(events).toContain('"device"');
    expect(events).not.toContain("Balance");
    expect(JSON.stringify(await listAudit(db.pool, { limit: 5 }))).not.toContain("Balance");
  });

  it("efface les mesures d'une provenance seulement, et elles ne reviennent pas", async () => {
    await ingestHealthExport(db.pool, keyring, weighIn("Autre Balance", "21:00:00", 73.1));
    expect(await readObservations(db.pool, keyring, range)).toHaveLength(4);
    expect(await eraseOriginObservations(db.pool, keyring, { source: "apple_health", origin: "Autre Balance" }, "owner")).toBe(2);
    const left = await readObservations(db.pool, keyring, range);
    expect(left.map((o) => o.origin)).toEqual(["Balance Exemple", "Balance Exemple"]);
    // Le poids du jour redevient celui de la pesée gardée.
    expect(await readMetric(db.pool, keyring, "weight", "2026-12-03", "2026-12-03")).toEqual([{ day: "2026-12-03", value: 72.4 }]);
    // Le renvoi de la source ne ramène rien.
    await ingestHealthExport(db.pool, keyring, weighIn("Autre Balance", "21:00:00", 73.1));
    expect(await readObservations(db.pool, keyring, range)).toHaveLength(2);
    expect(await readMetric(db.pool, keyring, "weight", "2026-12-03", "2026-12-03")).toEqual([{ day: "2026-12-03", value: 72.4 }]);
    expect(await eraseOriginObservations(db.pool, keyring, { source: "apple_health", origin: "Inconnue" }, "owner")).toBe(0);
  });
});
