import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { setModuleEnabled } from "@/lib/modules/settings";
import { compareDeployment, listMigrationNames, readDeploymentState } from "@/lib/system/version";
import { createTestDatabase, type TestDatabase } from "../support/database";

/** Réglages › Système › Version servie (plan unique 05) : lecture des seules métadonnées, sans rien écrire. */
let db: TestDatabase;
const directory = path.join(process.cwd(), "db", "migrations");
const now = new Date("2026-12-18T09:00:00Z");

beforeAll(async () => {
  db = await createTestDatabase("version_servie");
});
afterAll(async () => {
  await db?.drop();
});

const events = async () => Number((await db.pool.query<{ n: string }>(`SELECT count(*) AS n FROM events`)).rows[0]!.n);

describe("readDeploymentState", () => {
  it("compare les migrations du code à celles de la base, 0049 et suivantes comprises", async () => {
    const expected = await listMigrationNames(directory);
    expect(expected).not.toBeNull();
    expect(expected).toContain("0049_casquettes_et_habitudes.sql");
    const state = await readDeploymentState(db.pool, { web: "eb1e91d", expectedMigrations: expected, maxSilenceSeconds: 120, now });
    expect(state.appliedMigrations).toEqual(expected);
    const rows = compareDeployment(state);
    expect(rows.find((r) => r.id === "migrations")!.verdict).toBe("ok");
    expect(rows.find((r) => r.id === "migrations-recentes")!.verdict).toBe("ok");
  });

  it("ne garde que les workers qui battent encore, avec leur version", async () => {
    await db.pool.query(
      `INSERT INTO worker_heartbeats (worker, started_at, beat_at, version) VALUES
         ('worker@ancien', $1::timestamptz - interval '2 days', $1::timestamptz - interval '1 day', '677d4fa'),
         ('worker@actuel', $1::timestamptz - interval '1 hour', $1::timestamptz - interval '20 seconds', 'eb1e91d')`,
      [now],
    );
    const state = await readDeploymentState(db.pool, { web: "eb1e91d", expectedMigrations: null, maxSilenceSeconds: 120, now });
    expect(state.workers.map((w) => w.version)).toEqual(["eb1e91d"]);
    expect(compareDeployment(state).find((r) => r.id === "worker")!.verdict).toBe("ok");
  });

  it("relève les modules coupés et la présence de budgets, sans rien écrire", async () => {
    const before = await readDeploymentState(db.pool, { web: null, expectedMigrations: null, maxSilenceSeconds: 120, now });
    expect(before.budgets).toEqual({ categories: false, months: false });
    await setModuleEnabled(db.pool, "mails", false, "owner");
    const eventsBefore = await events();
    const after = await readDeploymentState(db.pool, { web: null, expectedMigrations: null, maxSilenceSeconds: 120, now });
    expect(after.modules.disabled).toContain("mails");
    expect(after.modules.enabled).toBe(before.modules.enabled - 1);
    // Lecture seule : aucun événement émis par le relevé.
    expect(await events()).toBe(eventsBefore);
  });

  it("répond « inconnu » quand le dossier des migrations n'est pas embarqué", async () => {
    expect(await listMigrationNames(path.join(directory, "absent"))).toBeNull();
  });
});
