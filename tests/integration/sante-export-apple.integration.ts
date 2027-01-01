import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { generateKey, parseKeyring } from "@/lib/crypto/field-encryption";
import { withTransaction } from "@/lib/db";
import { readMetric } from "@/domains/health/metrics";
import { ingestHealthExport } from "@/domains/sport/apple-health";
import type { StravaArchiveActivity } from "@/domains/sport/strava-archive";
import { importStravaArchive } from "@/domains/sport/treks";
import { runAction } from "@/actions/run";
import { createTestDatabase, type TestDatabase } from "../support/database";

/**
 * Import de l'historique de l'app Santé (export complet) sur une vraie base : il ne remplit que les trous,
 * la vérification à blanc ne garde rien, une sortie déjà venue de l'archive Strava n'est pas doublée.
 * Toutes les valeurs sont fictives.
 */
let db: TestDatabase;
const keyring = parseKeyring(`test:${generateKey()}`);
const steps = (points: [string, number][]) => ({
  data: { metrics: [{ name: "step_count", units: "count", data: points.map(([day, qty]) => ({ date: `${day} 12:00:00 +0000`, qty })) }] },
});
const count = async (table: string) => (await db.pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM ${table}`)).rows[0]!.n;
const run = {
  id: "apple-export:Running:2026-11-10 17:30:00 +0100",
  name: "Running",
  start: "2026-11-10 17:30:00 +0100",
  end: "2026-11-10 18:15:00 +0100",
  duration: 2700,
  distance: { qty: 8.2, units: "km" },
  activeEnergyBurned: { qty: 510, units: "kcal" },
  isIndoor: false,
};

beforeAll(async () => {
  db = await createTestDatabase("export_apple");
});
afterAll(async () => {
  await db?.drop();
});

describe("import de l'historique de l'app Santé", () => {
  it("ne remplit que les trous : un jour qui a déjà sa valeur la garde", async () => {
    // L'envoi de chaque jour a déjà donné le 2 décembre (valeur dédoublonnée par Apple).
    await ingestHealthExport(db.pool, keyring, steps([["2026-12-02", 9000]]));
    const receipt = await ingestHealthExport(
      db.pool,
      keyring,
      steps([
        ["2026-12-01", 4000],
        ["2026-12-02", 12_345],
      ]),
      { fillOnly: true },
    );
    expect(receipt).toMatchObject({ metrics: 1, alreadyThere: 1 });
    expect((await readMetric(db.pool, keyring, "steps", "2026-12-01", "2026-12-02")).map((m) => [m.day, m.value])).toEqual([
      ["2026-12-01", 4000],
      ["2026-12-02", 9000],
    ]);
    // Rejoué : plus rien de nouveau.
    expect(await ingestHealthExport(db.pool, keyring, steps([["2026-12-01", 4000]]), { fillOnly: true })).toMatchObject({
      metrics: 0,
      alreadyThere: 1,
    });
  });

  it("vérifie à blanc : annonce ce qui serait gardé et ne garde rien, même dans la transaction d'un appelant", async () => {
    const before = [await count("health_metrics"), await count("workouts"), await count("apple_health_receipts"), await count("events")];
    const payload = { data: { ...steps([["2026-11-20", 5000]]).data, workouts: [run] } };
    // C'est le cas réel : la couche d'actions appelle l'import dans sa propre transaction, qui, elle, est validée.
    const receipt = await withTransaction(db.pool, (client) =>
      ingestHealthExport(client, keyring, payload, { fillOnly: true, dryRun: true }),
    );
    expect(receipt).toMatchObject({ metrics: 1, workouts: { created: 1 } });
    expect([await count("health_metrics"), await count("workouts"), await count("apple_health_receipts"), await count("events")]).toEqual(
      before,
    );
  });

  it("une sortie déjà venue de l'archive Strava n'est pas doublée : elle est complétée", async () => {
    const activity: StravaArchiveActivity = {
      stravaId: "987654321",
      name: "Sortie fictive",
      type: "Run",
      sport: "running",
      description: null,
      startedAt: new Date("2026-11-10T16:31:00Z"),
      elapsedSeconds: 2690,
      movingSeconds: 2600,
      distanceM: 8200,
      elevationGainM: null,
      calories: null,
      temperatureC: null,
      filename: null,
    };
    await importStravaArchive(db.pool, keyring, [{ activity, points: null }], "owner");
    const receipt = await ingestHealthExport(db.pool, keyring, { data: { workouts: [run] } }, { fillOnly: true });
    expect(receipt.workouts).toMatchObject({ created: 0, duplicates: 1 });
    const rows = (
      await db.pool.query<{ strava_activity_id: string | null; active_kcal: number | null; health_alias_ids: string[] }>(
        `SELECT strava_activity_id, active_kcal, health_alias_ids FROM workouts WHERE started_at::date = '2026-11-10'`,
      )
    ).rows;
    // Une seule séance, qui garde son identifiant Strava et reçoit l'énergie qui lui manquait.
    expect(rows).toEqual([{ strava_activity_id: "987654321", active_kcal: 510, health_alias_ids: [run.id] }]);
    // Rejouée : reconnue par son identifiant, toujours une seule séance.
    await ingestHealthExport(db.pool, keyring, { data: { workouts: [run] } }, { fillOnly: true });
    expect((await db.pool.query(`SELECT 1 FROM workouts WHERE started_at::date = '2026-11-10'`)).rowCount).toBe(1);
  });

  it("l'action : « apply: false » ne garde rien, « apply: true » garde, et un agent n'y a pas droit", async () => {
    const services = { keyring: () => keyring };
    const before = await count("health_metrics");
    const payload = steps([["2026-10-01", 3000]]);
    const checked = await runAction(db.pool, { kind: "owner" }, "health.apple_export.import", { apply: false, payload }, {}, services);
    expect(checked).toMatchObject({ metrics: 1 });
    expect(await count("health_metrics")).toBe(before);
    const applied = await runAction(db.pool, { kind: "owner" }, "health.apple_export.import", { apply: true, payload }, {}, services);
    expect(applied).toMatchObject({ metrics: 1 });
    expect(await count("health_metrics")).toBe(before + 1);
    // Zone santé : aucune IA n'y écrit (ADR 0050).
    await expect(
      runAction(db.pool, { kind: "agent", agentId: "assistant" }, "health.apple_export.import", { apply: true, payload }, {}, services),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
});
