import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { listAudit } from "@/lib/audit/audit";
import { generateKey, parseKeyring } from "@/lib/crypto/field-encryption";
import { preferAuthority, readAuthority } from "@/domains/health/authority";
import { eraseOriginObservations, listDevices, removeDevice, saveDevice } from "@/domains/health/devices";
import { readMetric } from "@/domains/health/metrics";
import { createObject, removeObject } from "@/domains/inventory/objects";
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
    await removeDevice(db.pool, keyring, id, "owner");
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

  it("source qui fait foi : le poids du jour suit la balance désignée, se recalcule quand elle change, et rien n'est effacé", async () => {
    const weigh = (source: string, at: string, weight: number) =>
      ingestHealthExport(db.pool, keyring, {
        data: { metrics: [metric("weight_&_body_mass", "kg", [{ date: `${at} +0100`, qty: weight, source }])] },
      });
    const dayWeight = async (day: string) => (await readMetric(db.pool, keyring, "weight", day, day))[0]?.value;
    await weigh("Balance Foi", "2026-12-10 07:00:00", 72);
    await weigh("Montre Autre", "2026-12-10 20:00:00", 73.5);
    await weigh("Montre Autre", "2026-12-11 08:00:00", 73.1);
    // Sans désignation : la dernière pesée du jour.
    expect(await dayWeight("2026-12-10")).toBe(73.5);

    const scale = { alias: "Balance qui fait foi", category: "scale" as const, path: "apple_health" as const, origin: "Balance Foi" };
    // Pas de nom reçu, tension, ou une autre fiche déjà désignée : refusé.
    await expect(
      saveDevice(db.pool, keyring, null, { alias: "Sans nom", category: "scale", path: "manual", authoritativeFor: ["weight"] }, "owner"),
    ).rejects.toMatchObject({ code: "INVALID_INPUT" });
    await expect(saveDevice(db.pool, keyring, null, { ...scale, authoritativeFor: ["blood_pressure"] }, "owner")).rejects.toMatchObject({
      code: "INVALID_INPUT",
    });
    const id = await saveDevice(db.pool, keyring, null, { ...scale, authoritativeFor: ["weight"] }, "owner");
    await expect(
      saveDevice(
        db.pool,
        keyring,
        null,
        { alias: "Montre", category: "watch", path: "apple_health", origin: "Montre Autre", authoritativeFor: ["weight"] },
        "owner",
      ),
    ).rejects.toThrow(/fait déjà foi pour poids/);

    // Désignée : le jour où elle a pesé, sa pesée compte, même si une autre est plus tardive ; un jour sans elle garde l'autre.
    expect(await dayWeight("2026-12-10")).toBe(72);
    expect(await dayWeight("2026-12-11")).toBe(73.1);
    await weigh("Montre Autre", "2026-12-10 21:00:00", 73.8);
    expect(await dayWeight("2026-12-10")).toBe(72);

    // Les observations restent toutes là ; seule la lecture « valeur du jour » choisit.
    const authority = await readAuthority(db.pool, keyring);
    expect([...authority.entries()]).toEqual([["weight", "Balance Foi"]]);
    const all = (await readObservations(db.pool, keyring, { from: "2026-12-10", to: "2026-12-11" })).filter((o) => o.kind === "weight");
    expect(all).toHaveLength(4);
    expect(preferAuthority(all, authority).map((o) => [o.day, o.origin, o.value])).toEqual([
      ["2026-12-11", "Montre Autre", 73.1],
      ["2026-12-10", "Balance Foi", 72],
    ]);

    // La désignation retirée (puis la fiche) : le poids du jour redevient la dernière pesée.
    await saveDevice(db.pool, keyring, id, { ...scale, authoritativeFor: [] }, "owner");
    expect(await dayWeight("2026-12-10")).toBe(73.8);
    await saveDevice(db.pool, keyring, id, { ...scale, authoritativeFor: ["weight"] }, "owner");
    expect(await dayWeight("2026-12-10")).toBe(72);
    await removeDevice(db.pool, keyring, id, "owner");
    expect(await dayWeight("2026-12-10")).toBe(73.8);
    expect((await readAuthority(db.pool, keyring)).size).toBe(0);
  });

  it("relie une fiche à un objet de l'inventaire, dans la fiche chiffrée seulement, et refuse un objet absent", async () => {
    const objectId = await createObject(db.pool, { name: "Balance fictive de l'inventaire", category: "electronique" }, "owner");
    const fiche = { alias: "Balance reliée", category: "scale" as const, path: "manual" as const };
    await expect(saveDevice(db.pool, keyring, null, { ...fiche, inventoryItemId: crypto.randomUUID() }, "owner")).rejects.toMatchObject({
      code: "INVALID_INPUT",
    });
    const id = await saveDevice(db.pool, keyring, null, { ...fiche, inventoryItemId: objectId }, "owner");
    expect((await listDevices(db.pool, keyring)).find((d) => d.id === id)?.inventoryItemId).toBe(objectId);
    // Le lien n'est lisible nulle part en clair : ni dans les fiches, ni du côté de l'inventaire.
    expect(JSON.stringify((await db.pool.query(`SELECT * FROM health_devices`)).rows)).not.toContain(objectId);
    expect(
      (await db.pool.query(`SELECT count(*)::int AS n FROM item_links WHERE from_item_id = $1 OR to_item_id = $1`, [objectId])).rows[0].n,
    ).toBe(0);
    // Une fiche enregistrée sans lien (ou d'avant ce champ) n'en a pas ; un objet retiré ne casse pas la lecture.
    await saveDevice(db.pool, keyring, id, fiche, "owner");
    expect((await listDevices(db.pool, keyring)).find((d) => d.id === id)?.inventoryItemId).toBeNull();
    await saveDevice(db.pool, keyring, id, { ...fiche, inventoryItemId: objectId }, "owner");
    await removeObject(db.pool, objectId, "owner");
    expect((await listDevices(db.pool, keyring)).find((d) => d.id === id)?.inventoryItemId).toBe(objectId);
    await removeDevice(db.pool, keyring, id, "owner");
  });
});
