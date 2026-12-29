import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { listAudit } from "@/lib/audit/audit";
import { generateKey, parseKeyring } from "@/lib/crypto/field-encryption";
import { earliestHealthDay, readMetric, saveDailyMetrics } from "@/domains/health/metrics";
import {
  addManualObservation,
  observationCoverage,
  readObservations,
  removeObservation,
  saveObservations,
} from "@/domains/health/observations";
import { loadHealthReport } from "@/domains/health/report";
import { getTodayTiles, saveTodayTiles } from "@/domains/health/today-tiles";
import { ingestHealthExport, lastIgnoredDetails } from "@/domains/sport/apple-health";
import { createTestDatabase, type TestDatabase } from "../support/database";
import { rawText } from "../support/raw-rows";

/**
 * Socle des mesures (ADR 0058) : observations horodatées reçues d'Apple Santé,
 * sans doublon, chiffrées, et poids du jour qui suit les pesées gardées.
 * Données fictives.
 */
let db: TestDatabase;
const keyring = parseKeyring(`test:${generateKey()}`);
const DAY = "2026-12-03";
const range = { from: "2026-11-01", to: "2026-12-31" };

const metric = (name: string, units: string, data: unknown[]) => ({ name, units, data });
const envoi = (...metrics: unknown[]) => ({ data: { metrics } });
const morning = { date: `${DAY} 07:10:00 +0100`, source: "Balance Exemple" };
const scale = (weight = 72.4, fat = 18.4) =>
  envoi(
    metric("weight_&_body_mass", "kg", [{ ...morning, qty: weight }]),
    metric("body_fat_percentage", "%", [{ ...morning, qty: fat }]),
    metric("lean_body_mass", "kg", [{ ...morning, qty: 59.1 }]),
  );

beforeAll(async () => {
  db = await createTestDatabase("observations");
});

afterAll(async () => {
  await db?.drop();
});

describe("observations de santé", () => {
  it("garde les anciennes valeurs du jour lisibles, sans leur inventer d'heure ni d'appareil", async () => {
    // Rien de reçu : pas de premier jour. Ensuite, le premier jour mesuré sert à la période « tout ».
    expect(await earliestHealthDay(db.pool)).toBeNull();
    await saveDailyMetrics(db.pool, keyring, [{ kind: "weight", day: "2026-11-20", value: 73 }]);
    expect(await earliestHealthDay(db.pool)).toBe("2026-11-20");
    expect(await readObservations(db.pool, keyring, range)).toEqual([]);
    expect(await readMetric(db.pool, keyring, "weight", "2026-11-20", "2026-11-20")).toEqual([{ day: "2026-11-20", value: 73 }]);
  });

  it("reçoit une pesée et sa composition : même prise, chiffrées, provenance gardée", async () => {
    const receipt = await ingestHealthExport(db.pool, keyring, scale());
    // La pesée est le poids du jour ET une observation : la ligne de réception la compte une fois (4 valeurs, pas 5).
    const counted = (await db.pool.query(`SELECT metrics_saved FROM apple_health_receipts ORDER BY id DESC LIMIT 1`)).rows[0].metrics_saved;
    expect(counted).toBe(receipt.metrics + receipt.observations - 1);
    expect(receipt).toMatchObject({ metrics: 1, observations: 3, ignored: 0 });
    const observations = await readObservations(db.pool, keyring, range);
    expect(observations.map((o) => [o.kind, o.value, o.unit, o.nature, o.origin, o.source])).toEqual([
      ["body_fat_pct", 18.4, "%", "estimated", "Balance Exemple", "apple_health"],
      ["lean_mass", 59.1, "kg", "estimated", "Balance Exemple", "apple_health"],
      ["weight", 72.4, "kg", "measured", "Balance Exemple", "apple_health"],
    ]);
    expect(new Set(observations.map((o) => o.sessionId)).size).toBe(1);
    expect(observations[0]!.day).toBe(DAY);
    const raw = rawText((await db.pool.query(`SELECT * FROM health_observations`)).rows);
    for (const secret of ["18.4", "59.1", "72.4", "Balance"]) expect(raw).not.toContain(secret);
    const events = JSON.stringify((await db.pool.query(`SELECT type, payload FROM events WHERE type LIKE 'health.%'`)).rows);
    expect(events).toContain("health.observations_received");
    for (const secret of ["18.4", "59.1", "72.4", "Balance"]) expect(events).not.toContain(secret);
  });

  it("un renvoi identique ne crée rien ; une valeur corrigée par la source remplace la sienne", async () => {
    expect(await ingestHealthExport(db.pool, keyring, scale())).toMatchObject({ observations: 0 });
    expect(await ingestHealthExport(db.pool, keyring, scale(72.4, 18.9))).toMatchObject({ observations: 1 });
    const observations = await readObservations(db.pool, keyring, range);
    expect(observations).toHaveLength(3);
    expect(observations.find((o) => o.kind === "body_fat_pct")!.value).toBe(18.9);
  });

  it("deux pesées du même jour restent deux observations ; le poids du jour est la dernière, même reçue dans le désordre", async () => {
    await ingestHealthExport(db.pool, keyring, envoi(metric("weight_&_body_mass", "kg", [{ date: `${DAY} 21:30:00 +0100`, qty: 73.1 }])));
    // L'envoi du matin revient après celui du soir : il ne reprend pas la place de la dernière pesée.
    await ingestHealthExport(db.pool, keyring, envoi(metric("weight_&_body_mass", "kg", [{ ...morning, qty: 72.4 }])));
    const weights = (await readObservations(db.pool, keyring, { ...range, kinds: ["weight"] })).map((o) => o.value);
    expect(weights).toEqual([73.1, 72.4]);
    expect(await readMetric(db.pool, keyring, "weight", DAY, DAY)).toEqual([{ day: DAY, value: 73.1 }]);
  });

  it("une prise de tension garde ses deux chiffres ; un envoi incomplet ou inconnu est compté, pas inventé", async () => {
    const receipt = await ingestHealthExport(
      db.pool,
      keyring,
      envoi(
        metric("blood_pressure", "mmHg", [
          { date: `${DAY} 08:00:00 +0100`, systolic: 124, diastolic: 79 },
          { date: `${DAY} 20:00:00 +0100`, systolic: 118 },
        ]),
        metric("lean_body_mass", "st", [{ date: `${DAY} 08:00:00 +0100`, qty: 9 }]),
      ),
    );
    expect(receipt).toMatchObject({ observations: 1, ignored: 2 });
    // Ce qui n'a pas été gardé : nom et raison, chiffrés, lisibles avec le trousseau seulement.
    expect((await lastIgnoredDetails(db.pool, keyring))!.details).toEqual([
      { name: "blood_pressure", reason: "unreadable", unit: "mmHg", count: 1 },
      { name: "lean_body_mass", reason: "unknown_unit", unit: "st", count: 1 },
    ]);
    const receipts = JSON.stringify((await db.pool.query(`SELECT * FROM apple_health_receipts`)).rows);
    expect(receipts).not.toContain("lean_body_mass");
    expect(receipts).not.toContain("blood_pressure");
    const pressures = await readObservations(db.pool, keyring, { ...range, kinds: ["blood_pressure"] });
    expect(pressures.map((o) => o.value)).toEqual([{ systolic: 124, diastolic: 79 }]);
    // Une tension n'appartient pas à la prise de la balance.
    expect(pressures[0]!.sessionId).toBeNull();
    expect(pressures[0]!.origin).toBeNull();
  });

  it("une observation retirée s'efface, ne revient pas au renvoi, et le poids du jour suit", async () => {
    const evening = (await readObservations(db.pool, keyring, { ...range, kinds: ["weight"] }))[0]!;
    await removeObservation(db.pool, keyring, evening.id, "owner");
    expect(await readMetric(db.pool, keyring, "weight", DAY, DAY)).toEqual([{ day: DAY, value: 72.4 }]);
    const again = await ingestHealthExport(
      db.pool,
      keyring,
      envoi(metric("weight_&_body_mass", "kg", [{ date: `${DAY} 21:30:00 +0100`, qty: 73.1 }])),
    );
    expect(again).toMatchObject({ observations: 0, ignored: 1 });
    expect((await lastIgnoredDetails(db.pool, keyring))!.details).toEqual([
      { name: "observations", reason: "removed", unit: null, count: 1 },
    ]);
    expect((await readObservations(db.pool, keyring, { ...range, kinds: ["weight"] })).map((o) => o.value)).toEqual([72.4]);
    expect(await readMetric(db.pool, keyring, "weight", DAY, DAY)).toEqual([{ day: DAY, value: 72.4 }]);
    await expect(removeObservation(db.pool, keyring, evening.id, "owner")).rejects.toMatchObject({ code: "NOT_FOUND" });
    const audit = JSON.stringify(await listAudit(db.pool, { limit: 5 }));
    expect(audit).toContain("health.record_deleted");
    expect(audit).not.toContain("73.1");

    // Dernière pesée du jour retirée aussi : plus de poids ce jour-là, jamais un zéro.
    const last = (await readObservations(db.pool, keyring, { ...range, kinds: ["weight"] }))[0]!;
    await removeObservation(db.pool, keyring, last.id, "owner");
    expect(await readMetric(db.pool, keyring, "weight", DAY, DAY)).toEqual([]);
    // Le jour d'avant ce socle n'a pas bougé.
    expect(await readMetric(db.pool, keyring, "weight", "2026-11-20", "2026-11-20")).toEqual([{ day: "2026-11-20", value: 73 }]);
  });

  it("refuse une valeur hors bornes à l'écriture, et dit ce qui est reçu sans aucune valeur", async () => {
    const report = await saveObservations(
      db.pool,
      keyring,
      [{ kind: "spo2", measuredAt: new Date("2026-12-04T02:00:00Z"), utcOffsetMinutes: null, value: 140, origin: null }],
      "manual",
    );
    expect(report).toMatchObject({ created: 0, refused: 1 });
    const coverage = await observationCoverage(db.pool);
    expect(coverage).toContainEqual({ kind: "body_fat_pct", source: "apple_health", lastDay: DAY, count: 1 });
    expect(coverage.find((c) => c.kind === "weight")).toBeUndefined();
    expect(JSON.stringify(coverage)).not.toContain("18.9");
  });

  it("saisie à la main : tension appariée, bornes, heure à venir, doublon, poids du jour", async () => {
    await addManualObservation(
      db.pool,
      keyring,
      { kind: "blood_pressure", day: "2026-12-05", time: "08:15", systolic: 121, diastolic: 77 },
      "owner",
    );
    const [pressure] = await readObservations(db.pool, keyring, { from: "2026-12-05", to: "2026-12-05" });
    expect(pressure).toMatchObject({ source: "manual", origin: null, value: { systolic: 121, diastolic: 77 }, day: "2026-12-05" });
    // 08:15 à Bruxelles en hiver.
    expect(pressure!.measuredAt.toISOString()).toBe("2026-12-05T07:15:00.000Z");

    const refuse = (input: Parameters<typeof addManualObservation>[2]) => addManualObservation(db.pool, keyring, input, "owner");
    // Des livres prises pour des kilos, une fraction, une tension à moitié ou inversée : refusées, rien n'est écrit.
    await expect(refuse({ kind: "body_fat_pct", day: "2026-12-05", time: "08:00", value: 0.18 })).rejects.toMatchObject({
      code: "INVALID_INPUT",
    });
    await expect(refuse({ kind: "blood_pressure", day: "2026-12-05", time: "09:00", systolic: 120 })).rejects.toThrow();
    await expect(refuse({ kind: "blood_pressure", day: "2026-12-05", time: "09:00", systolic: 77, diastolic: 121 })).rejects.toMatchObject({
      code: "INVALID_INPUT",
    });
    await expect(refuse({ kind: "waist", day: "2100-01-01", time: "08:00", value: 82 })).rejects.toMatchObject({ code: "INVALID_INPUT" });
    await expect(refuse({ kind: "blood_pressure", day: "2026-12-05", time: "08:15", systolic: 121, diastolic: 77 })).rejects.toMatchObject({
      code: "CONFLICT",
    });
    expect(await readObservations(db.pool, keyring, { from: "2026-12-05", to: "2026-12-05" })).toHaveLength(1);

    // Un poids saisi devient le poids du jour ; retiré, il n'y en a plus.
    await addManualObservation(db.pool, keyring, { kind: "weight", day: "2026-12-06", time: "07:00", value: 72.8 }, "owner");
    expect(await readMetric(db.pool, keyring, "weight", "2026-12-06", "2026-12-06")).toEqual([{ day: "2026-12-06", value: 72.8 }]);
    const [weight] = await readObservations(db.pool, keyring, { from: "2026-12-06", to: "2026-12-06" });
    await removeObservation(db.pool, keyring, weight!.id, "owner");
    expect(await readMetric(db.pool, keyring, "weight", "2026-12-06", "2026-12-06")).toEqual([]);
    await expect(refuse({ kind: "weight", day: "2026-12-06", time: "07:00", value: 72.8 })).rejects.toMatchObject({ code: "CONFLICT" });
    const events = JSON.stringify((await db.pool.query(`SELECT payload FROM events WHERE type = 'health.record_changed'`)).rows);
    expect(events).toContain("observation");
    expect(events).not.toContain("72.8");
  });

  it("rapport de suivi : lit les mesures du jour et les observations gardées, avec leur provenance, sans rien écrire", async () => {
    const rows = async () =>
      (await db.pool.query(`SELECT (SELECT count(*) FROM health_observations) + (SELECT count(*) FROM health_metrics) AS n`)).rows[0].n;
    const before = await rows();
    // Semaine du 30 novembre au 6 décembre : la pesée du 3 a été retirée plus haut, la tension saisie le 5 reste.
    const report = await loadHealthReport(db.pool, keyring, "semaine", "2026-12-06");
    expect(report.from).toBe("2026-11-30");
    expect(report.lines.find((l) => l.key === "body_fat_pct")).toMatchObject({
      value: 18.9,
      measuredDays: 1,
      origins: ["Apple Santé · Balance Exemple"],
    });
    expect(report.lines.find((l) => l.key === "weight")).toBeUndefined();
    expect(report.pressures.map((p) => [p.systolic, p.diastolic, p.origin])).toEqual([
      [121, 77, "Saisie"],
      [124, 79, "Apple Santé · appareil non précisé"],
    ]);
    expect(await rows()).toBe(before);
  });

  it("fréquence cardiaque du jour : reçue d'Apple Santé, chiffrée, remplacée au renvoi, absente de la forme du jour", async () => {
    const send = (max: number) =>
      ingestHealthExport(db.pool, keyring, {
        data: {
          metrics: [{ name: "heart_rate", units: "count/min", data: [{ date: "2026-11-22 00:00:00 +0100", Min: 47, Avg: 64, Max: max }] }],
        },
      });
    expect(await send(151)).toMatchObject({ metrics: 1, ignored: 0 });
    expect(await send(163)).toMatchObject({ metrics: 1 });
    expect(await readMetric(db.pool, keyring, "heart_rate", "2026-11-22", "2026-11-22")).toEqual([
      { day: "2026-11-22", value: { min: 47, avg: 64, max: 163, samples: 1 } },
    ]);
    const row = (await db.pool.query(`SELECT value_encrypted, source FROM health_metrics WHERE kind = 'heart_rate'`)).rows;
    expect(row).toHaveLength(1);
    // La valeur est chiffrée (format « v1.… »), pas le JSON en clair. Chercher « 47 », « 64 » ou « 163 » dans le
    // texte chiffré échouait au hasard : ces chiffres apparaissent une fois sur quinze environ dans du base64.
    expect(row[0].value_encrypted).toMatch(/^v1\./);
    expect(row[0].value_encrypted).not.toMatch(/[{}":]/);
    expect(row[0].source).toBe("apple_health");
    // Le rapport de suivi la reprend comme une moyenne du jour.
    const report = await loadHealthReport(db.pool, keyring, "semaine", "2026-11-25");
    expect(report.lines.find((l) => l.key === "heart_rate")).toMatchObject({ value: 64, measuredDays: 1, unit: "bpm" });
  });

  it("lit toutes les observations, page par page, sans doublon ni oubli, dans le même ordre", async () => {
    const whole = { from: "2000-01-01", to: "2100-01-01" };
    // Sept observations dont trois à la même seconde (une pesée et sa composition) : la coupure de page tombe dedans.
    const at = new Date("2026-10-10T06:30:00Z");
    await saveObservations(
      db.pool,
      keyring,
      [
        { kind: "weight", measuredAt: at, utcOffsetMinutes: 120, value: 74, origin: "Balance Exemple" },
        { kind: "body_fat_pct", measuredAt: at, utcOffsetMinutes: 120, value: 19, origin: "Balance Exemple" },
        { kind: "lean_mass", measuredAt: at, utcOffsetMinutes: 120, value: 58, origin: "Balance Exemple" },
        ...[1, 2, 3, 4].map((d) => ({
          kind: "spo2" as const,
          measuredAt: new Date(`2026-10-1${d}T22:00:00Z`),
          utcOffsetMinutes: 120,
          value: 96,
          origin: "Montre Exemple",
        })),
      ],
      "apple_health",
    );
    const all = await readObservations(db.pool, keyring, whole);
    expect(all.length).toBeGreaterThanOrEqual(7);
    for (const pageSize of [1, 2, 3]) {
      const paged = await readObservations(db.pool, keyring, { ...whole, pageSize });
      expect(paged.map((o) => o.id)).toEqual(all.map((o) => o.id));
    }
    // Une limite demandée rend les plus récentes, même à cheval sur plusieurs pages.
    expect((await readObservations(db.pool, keyring, { ...whole, limit: 5, pageSize: 2 })).map((o) => o.id)).toEqual(
      all.slice(0, 5).map((o) => o.id),
    );
  });

  it("tuiles d'Aujourd'hui : les six d'origine par défaut, un choix gardé dans l'ordre de la grille, sans rien dire du choix dans l'événement", async () => {
    expect(await getTodayTiles(db.pool)).toEqual(["vo2max", "sleep", "resting_hr", "hrv", "steps", "weight"]);
    expect(await saveTodayTiles(db.pool, { kinds: ["body_fat_pct", "sleep", "heart_rate"] }, "owner")).toEqual([
      "sleep",
      "heart_rate",
      "body_fat_pct",
    ]);
    expect(await getTodayTiles(db.pool)).toEqual(["sleep", "heart_rate", "body_fat_pct"]);
    await expect(saveTodayTiles(db.pool, { kinds: [] }, "owner")).rejects.toThrow();
    expect(await getTodayTiles(db.pool)).toEqual(["sleep", "heart_rate", "body_fat_pct"]);
    const event = (await db.pool.query(`SELECT payload FROM events WHERE type = 'health.record_changed' ORDER BY id DESC LIMIT 1`)).rows[0];
    expect(event.payload).toEqual({ part: "today_tiles", action: "updated" });
    // Une sorte écrite par une version plus récente, inconnue d'ici : ignorée à la lecture.
    await db.pool.query(`UPDATE health_today_tiles SET kinds = '{weight,sorte_future}'`);
    expect(await getTodayTiles(db.pool)).toEqual(["weight"]);
  });

  it("saisie à la main par membre : gardée avec son membre, bornée comme un membre, refusée pour un poids", async () => {
    const entry = { kind: "lean_mass" as const, day: "2026-10-20", time: "07:30" };
    // 3,4 kg : refusé pour le corps entier, accepté pour un bras.
    await expect(addManualObservation(db.pool, keyring, { ...entry, value: 3.4 }, "owner")).rejects.toMatchObject({
      code: "INVALID_INPUT",
    });
    await addManualObservation(db.pool, keyring, { ...entry, value: 3.4, segment: "left_arm" }, "owner");
    await addManualObservation(db.pool, keyring, { ...entry, value: 59.2 }, "owner");
    const day = await readObservations(db.pool, keyring, { kinds: ["lean_mass"], from: "2026-10-20", to: "2026-10-20" });
    expect(day.map((o) => [o.segment, o.value, o.source]).sort()).toEqual([
      ["", 59.2, "manual"],
      ["left_arm", 3.4, "manual"],
    ]);
    await expect(addManualObservation(db.pool, keyring, { ...entry, value: 0.05, segment: "left_arm" }, "owner")).rejects.toThrow(
      /entre 0[.,]2 et/,
    );
    await expect(
      addManualObservation(db.pool, keyring, { kind: "weight", day: "2026-10-20", time: "07:30", value: 9, segment: "left_arm" }, "owner"),
    ).rejects.toThrow();
  });
});
