import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { generateKey, parseKeyring } from "@/lib/crypto/field-encryption";
import { listAudit } from "@/lib/audit/audit";
import { createLogger } from "@/lib/logger";
import { addDays, localDate } from "@/lib/time";
import { garminConnector } from "@/connectors/garmin";
import { connectGarmin, GARMIN_CONNECTOR_ID } from "@/connectors/garmin-accounts";
import { runConnectorSync } from "@/connectors/runner";
import { getConnector, readSecrets } from "@/connectors/store";
import { readMetric, saveDailyMetrics } from "@/domains/health/metrics";
import { createTestDatabase, type TestDatabase } from "../support/database";
import { FAKE_GARMIN_KEY, FakeGarmin } from "../support/fake-garmin";

/**
 * Garmin (lot 20) contre une fausse API personnelle : clé essayée et gardée
 * chiffrée, Body Battery et VFC lues avec peu de requêtes, jeton réutilisé
 * puis renouvelé, et surtout pas de double valeur avec Apple Santé.
 */
let db: TestDatabase;
let garmin: FakeGarmin;
const keyring = parseKeyring(`test:${generateKey()}`);
const logger = createLogger("error", {}, () => {});
const today = localDate();
const yesterday = addDays(today, -1);

const sync = async () =>
  runConnectorSync(db.pool, keyring, (await getConnector(db.pool, GARMIN_CONNECTOR_ID))!, garminConnector(), logger, "manual");

beforeAll(async () => {
  db = await createTestDatabase("garmin");
  garmin = await new FakeGarmin().start();
  garmin.hrvByDay.set(yesterday, 47).set(today, 51);
  garmin.batteryByDay.set(yesterday, 82).set(today, 91);
});

afterAll(async () => {
  await garmin?.stop();
  await db?.drop();
});

describe("Garmin", () => {
  it("essaie la clé avant de la garder, chiffrée, et ne la note nulle part", async () => {
    await expect(
      connectGarmin(db.pool, keyring, { apiKey: "mauvaise-cle-000" }, "owner", {}, { apiUrl: garmin.url }),
    ).rejects.toMatchObject({
      code: "INVALID_INPUT",
    });
    await connectGarmin(db.pool, keyring, { apiKey: FAKE_GARMIN_KEY }, "owner", {}, { apiUrl: garmin.url });
    const raw = (await db.pool.query<{ s: string }>(`SELECT secrets_encrypted AS s FROM connectors WHERE id = 'garmin'`)).rows[0]!.s;
    expect(raw).not.toContain(FAKE_GARMIN_KEY);
    expect(JSON.stringify(await listAudit(db.pool, { limit: 5 }))).not.toContain(FAKE_GARMIN_KEY);
  });

  it("Apple Santé ne remplace jamais la VFC de Garmin, et Garmin remplace celle d'Apple Santé", async () => {
    // Apple Santé a déjà envoyé une VFC pour hier ; Garmin la remplace, une seule valeur par jour.
    await saveDailyMetrics(db.pool, keyring, [{ kind: "hrv", day: yesterday, value: 30 }]);
    const before = garmin.requests.length;
    expect(await sync()).toMatchObject({ status: "ok" });
    // Le jeton obtenu au branchement sert encore : deux lectures, aucune nouvelle demande de jeton.
    expect(garmin.requests.slice(before).map((r) => r.path.split("/")[1])).toEqual(["hrv-service", "wellness-service"]);
    expect(await readMetric(db.pool, keyring, "hrv", yesterday, today)).toEqual([
      { day: yesterday, value: 47 },
      { day: today, value: 51 },
    ]);
    expect(await readMetric(db.pool, keyring, "body_battery", yesterday, today)).toEqual([
      { day: yesterday, value: 82 },
      { day: today, value: 91 },
    ]);
    // Un envoi d'Apple Santé arrivé ensuite ne change rien à la VFC de Garmin ; le pouls au repos, lui, reste à Apple Santé.
    expect(
      await saveDailyMetrics(db.pool, keyring, [
        { kind: "hrv", day: today, value: 25 },
        { kind: "resting_hr", day: today, value: 58 },
      ]),
    ).toBe(1);
    expect((await readMetric(db.pool, keyring, "hrv", today, today))[0]!.value).toBe(51);
    const rows = await db.pool.query(`SELECT kind, count(*)::int AS n FROM health_metrics WHERE day = $1 GROUP BY kind ORDER BY kind`, [
      today,
    ]);
    expect(rows.rows).toEqual([
      { kind: "body_battery", n: 1 },
      { kind: "hrv", n: 1 },
      { kind: "resting_hr", n: 1 },
    ]);
  });

  it("renouvelle un jeton refusé une fois, puis passe « à réautoriser » si la clé l'est aussi", async () => {
    garmin.validTokens.clear();
    expect(await sync()).toMatchObject({ status: "ok" });
    const secrets = (await readSecrets(db.pool, keyring, GARMIN_CONNECTOR_ID)) as { accessToken: string };
    expect(garmin.validTokens.has(secrets.accessToken)).toBe(true);

    garmin.validTokens.clear();
    const broken = garminConnector({
      fetch: async (input, init) => {
        const url = String(input);
        if (url.includes("personal-api-key/token")) return new Response("{}", { status: 401 });
        return fetch(input, init);
      },
    });
    const outcome = await runConnectorSync(db.pool, keyring, (await getConnector(db.pool, GARMIN_CONNECTOR_ID))!, broken, logger, "manual");
    expect(outcome.status).toBe("error");
    const row = (await getConnector(db.pool, GARMIN_CONNECTOR_ID))!;
    expect(row.status).toBe("needs_auth");
    expect(row.last_error).toMatch(/nouvelle clé/);
  });
});
