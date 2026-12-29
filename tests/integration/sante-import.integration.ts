import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { listAudit } from "@/lib/audit/audit";
import { generateKey, parseKeyring } from "@/lib/crypto/field-encryption";
import { withTransaction } from "@/lib/db";
import { runFileImport } from "@/domains/health/file-import";
import { readMetric } from "@/domains/health/metrics";
import { readObservations, removeObservation } from "@/domains/health/observations";
import { ingestHealthExport } from "@/domains/sport/apple-health";
import { createTestDatabase, type TestDatabase } from "../support/database";
import { rawText } from "../support/raw-rows";

/** Import d'un fichier de mesures (lot B) : vérification à blanc, écriture confirmée, sans doublon. Fichier fictif. */
let db: TestDatabase;
const keyring = parseKeyring(`test:${generateKey()}`);
const range = { from: "2026-11-01", to: "2026-12-31" };
const text = [
  "Date;Poids;Muscle;SYS;DIA",
  "2026-12-03 07:10;72,4;55,2;124;79",
  "2026-12-04 07:05;72,1;55,0;;",
  "2026-12-05 07:00;abc;54,9;120;",
].join("\n");
const mapping = {
  dateColumn: 0,
  dateFormat: "iso" as const,
  columns: [
    { index: 1, kind: "weight" as const, unit: "kg" },
    { index: 2, kind: "muscle_mass" as const, unit: "kg" },
  ],
  pressure: { systolic: 3, diastolic: 4, unit: "mmHg" as const },
  origin: "Balance Exemple",
};
const rows = async () => (await db.pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM health_observations`)).rows[0]!.n;

beforeAll(async () => {
  db = await createTestDatabase("import_fichier");
});

afterAll(async () => {
  await db?.drop();
});

describe("import d'un fichier de mesures", () => {
  it("vérifie à blanc : annonce ce qui serait écrit, et n'écrit rien", async () => {
    const report = await runFileImport(db.pool, keyring, { text, mapping, apply: false }, "owner");
    expect(report).toMatchObject({ applied: false, rows: 3, readable: 6, created: 6, updated: 0, unchanged: 0, duplicates: 0 });
    expect(report.ignored).toEqual({ date: 0, no_time: 0, future: 0, value: 2 });
    expect(await rows()).toBe(0);
    expect(await readMetric(db.pool, keyring, "weight", "2026-12-03", "2026-12-05")).toEqual([]);
    expect((await db.pool.query(`SELECT 1 FROM events WHERE type = 'health.observations_received'`)).rowCount).toBe(0);
  });

  it("vérifie à blanc sans rien écrire même dans la transaction d'un appelant, qui, elle, est validée", async () => {
    // C'est le cas réel : la couche d'actions appelle l'import dans sa propre transaction.
    const report = await withTransaction(db.pool, async (client) => {
      const inner = await runFileImport(client, keyring, { text, mapping, apply: false }, "owner");
      await client.query(`SELECT 1`);
      return inner;
    });
    expect(report).toMatchObject({ applied: false, created: 6 });
    expect(await rows()).toBe(0);
    expect(await readMetric(db.pool, keyring, "weight", "2026-12-03", "2026-12-05")).toEqual([]);
  });

  it("importe ce qui a été vérifié : chiffré, provenance « fichier », poids du jour mis à jour", async () => {
    const report = await runFileImport(db.pool, keyring, { text, mapping, apply: true }, "owner");
    expect(report).toMatchObject({ applied: true, created: 6 });
    const observations = await readObservations(db.pool, keyring, range);
    expect(observations).toHaveLength(6);
    expect(new Set(observations.map((o) => `${o.source}|${o.origin}`))).toEqual(new Set(["file|Balance Exemple"]));
    expect(observations.find((o) => o.kind === "muscle_mass" && o.day === "2026-12-03")).toMatchObject({
      value: 55.2,
      nature: "estimated",
    });
    expect(await readMetric(db.pool, keyring, "weight", "2026-12-03", "2026-12-05")).toEqual([
      { day: "2026-12-03", value: 72.4 },
      { day: "2026-12-04", value: 72.1 },
    ]);
    const raw = rawText((await db.pool.query(`SELECT * FROM health_observations`)).rows);
    for (const secret of ["72.4", "55.2", "Balance"]) expect(raw).not.toContain(secret);
    const audit = JSON.stringify(await listAudit(db.pool, { limit: 5 }));
    expect(audit).toContain("health.file_imported");
    for (const secret of ["72.4", "Balance", "Poids"]) expect(audit).not.toContain(secret);
  });

  it("le même fichier une seconde fois ne double rien ; une valeur corrigée dans le fichier remplace la sienne", async () => {
    expect(await runFileImport(db.pool, keyring, { text, mapping, apply: true }, "owner")).toMatchObject({ created: 0, unchanged: 6 });
    expect(await rows()).toBe(6);
    const corrected = text.replace("72,4", "72,6");
    expect(await runFileImport(db.pool, keyring, { text: corrected, mapping, apply: true }, "owner")).toMatchObject({
      created: 0,
      updated: 1,
      unchanged: 5,
    });
    expect(await readMetric(db.pool, keyring, "weight", "2026-12-03", "2026-12-03")).toEqual([{ day: "2026-12-03", value: 72.6 }]);
  });

  it("ne reprend pas une mesure déjà reçue d'Apple Santé à la même minute, ni une observation retirée", async () => {
    await ingestHealthExport(db.pool, keyring, {
      data: {
        metrics: [
          { name: "weight_&_body_mass", units: "kg", data: [{ date: "2026-12-10 07:00:30 +0100", qty: 71.8, source: "Balance Exemple" }] },
        ],
      },
    });
    const more = "Date;Poids;Muscle;SYS;DIA\n2026-12-10 07:00;71,8;54,8;;";
    const report = await runFileImport(db.pool, keyring, { text: more, mapping, apply: true }, "owner");
    expect(report).toMatchObject({ readable: 2, created: 1, duplicates: 1 });
    expect(
      (await readObservations(db.pool, keyring, { from: "2026-12-10", to: "2026-12-10", kinds: ["weight"] })).map((o) => o.source),
    ).toEqual(["apple_health"]);

    const muscle = (await readObservations(db.pool, keyring, { from: "2026-12-10", to: "2026-12-10", kinds: ["muscle_mass"] }))[0]!;
    await removeObservation(db.pool, keyring, muscle.id, "owner");
    expect(await runFileImport(db.pool, keyring, { text: more, mapping, apply: true }, "owner")).toMatchObject({
      created: 0,
      refused: 1,
      duplicates: 1,
    });
  });

  it("refuse un fichier illisible ou une colonne qui n'existe pas, sans rien écrire", async () => {
    const before = await rows();
    await expect(runFileImport(db.pool, keyring, { text: "Date;Poids", mapping, apply: true }, "owner")).rejects.toMatchObject({
      code: "INVALID_INPUT",
    });
    await expect(
      runFileImport(db.pool, keyring, { text: "Date;Poids\n2026-12-03 07:10;72", mapping, apply: true }, "owner"),
    ).rejects.toMatchObject({ code: "INVALID_INPUT" });
    await expect(runFileImport(db.pool, keyring, { text: "x".repeat(1_000_001), mapping, apply: true }, "owner")).rejects.toThrow();
    expect(await rows()).toBe(before);
  });

  it("importe une mesure par membre à côté du corps entier, sans toucher au poids du jour", async () => {
    const limbs = {
      dateColumn: 0,
      dateFormat: "iso" as const,
      columns: [
        { index: 1, kind: "lean_mass" as const, unit: "kg" },
        { index: 2, kind: "lean_mass" as const, unit: "kg", segment: "left_arm" as const },
        { index: 3, kind: "lean_mass" as const, unit: "kg", segment: "trunk" as const },
      ],
      origin: "Balance Exemple",
    };
    const csv = "date,maigre,bras gauche,tronc\n2026-12-12 07:00,59.3,3.4,27.2\n";
    const report = await runFileImport(db.pool, keyring, { text: csv, mapping: limbs, apply: true }, "owner");
    expect(report).toMatchObject({ applied: true, created: 3, duplicates: 0 });
    const stored = (
      await db.pool.query(`SELECT segment FROM health_observations WHERE kind = 'lean_mass' AND day = '2026-12-12' ORDER BY segment`)
    ).rows.map((r) => r.segment);
    expect(stored).toEqual(["", "left_arm", "trunk"]);
    // Un renvoi identique ne crée rien : la clé d'une observation tient compte du membre.
    expect(await runFileImport(db.pool, keyring, { text: csv, mapping: limbs, apply: true }, "owner")).toMatchObject({
      created: 0,
      unchanged: 3,
    });
    expect(await readMetric(db.pool, keyring, "weight", "2026-12-12", "2026-12-12")).toEqual([]);
  });
});
