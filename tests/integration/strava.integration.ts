import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { listAudit } from "@/lib/audit/audit";
import { generateKey, parseKeyring } from "@/lib/crypto/field-encryption";
import { listEvents } from "@/lib/events/events";
import { createLogger } from "@/lib/logger";
import { runConnectorSync } from "@/connectors/runner";
import {
  disconnectStrava,
  finishStravaConnection,
  saveStravaApp,
  startStravaConnection,
  STRAVA_CONNECTOR_ID,
  stravaStatus,
} from "@/connectors/sport-accounts";
import { stravaConnector } from "@/connectors/strava";
import { STRAVA_NEW_BASE, STRAVA_OLD_BASE, stravaApiBases } from "@/connectors/strava/api";
import { getConnector } from "@/connectors/store";
import { listStravaActivities, listStravaGear, purgeStravaCache } from "@/domains/sport/strava";
import { createTestDatabase, type TestDatabase } from "../support/database";
import { FAKE_STRAVA_CLIENT, FakeStrava } from "../support/fake-strava";

/**
 * Strava (lot 5, ADR 0028), contre un faux Strava : branchement OAuth (sans
 * PKCE, portées séparées par des virgules), cache de 7 jours au plus, jamais
 * d'élément, renouvellement du jeton, débranchement avec révocation.
 * Activités fictives.
 */
let db: TestDatabase;
let strava: FakeStrava;
const keyring = parseKeyring(`test:${generateKey()}`);
const logger = createLogger("error", {}, () => {});
const redirectUri = "https://sylas.example.test/api/sport/strava/retour";

function deps() {
  return { endpoints: strava.endpoints, apiBases: [strava.apiBase], revokeUrl: `${strava.url}/oauth/revoke` };
}

async function connect(scope = "read,activity:read_all,profile:read_all") {
  const { authorizeUrl } = await startStravaConnection(db.pool, keyring, redirectUri, { endpoints: strava.endpoints });
  const state = new URL(authorizeUrl).searchParams.get("state");
  return finishStravaConnection(
    db.pool,
    keyring,
    { state, code: strava.issueCode(), error: null, scope },
    { redirectUri, actor: "owner", deps: deps() },
  );
}

async function sync(now = new Date()) {
  const definition = stravaConnector({ endpoints: strava.endpoints, apiBases: [strava.apiBase], now: () => now });
  return runConnectorSync(db.pool, keyring, (await getConnector(db.pool, STRAVA_CONNECTOR_ID))!, definition, logger, "manual");
}

beforeAll(async () => {
  db = await createTestDatabase("strava");
  strava = await new FakeStrava().start();
  strava.addActivity({ id: 9_000_000_001, name: "Sortie fictive du matin", hoursAgo: 30, distance: 42_000, kudos: 7 });
  strava.addActivity({ id: 9_000_000_002, name: "Course fictive", sportType: "Run", hoursAgo: 5, distance: 8000, gearId: "g222" });
  strava.addActivity({ id: 9_000_000_003, name: "Vieille sortie fictive", hoursAgo: 24 * 9 });
});

afterAll(async () => {
  await strava?.stop();
  await db?.drop();
});

describe("adresse de l'API Strava", () => {
  it("passe à la nouvelle adresse aux dates annoncées par Strava", () => {
    expect(stravaApiBases(new Date("2026-12-03T10:00:00Z"))).toEqual([STRAVA_OLD_BASE]);
    expect(stravaApiBases(new Date("2027-02-01T10:00:00Z"))).toEqual([STRAVA_NEW_BASE, STRAVA_OLD_BASE]);
    expect(stravaApiBases(new Date("2027-06-02T10:00:00Z"))).toEqual([STRAVA_NEW_BASE]);
  });
});

describe("branchement", () => {
  it("refuse de partir sans application Strava", async () => {
    await expect(startStravaConnection(db.pool, keyring, redirectUri, { endpoints: strava.endpoints })).rejects.toThrow(/Strava absente/);
  });

  it("demande la lecture des activités et du profil, sans PKCE", async () => {
    await saveStravaApp(db.pool, keyring, { clientId: FAKE_STRAVA_CLIENT.id, clientSecret: FAKE_STRAVA_CLIENT.secret }, "owner");
    const { authorizeUrl } = await startStravaConnection(db.pool, keyring, redirectUri, { endpoints: strava.endpoints });
    const url = new URL(authorizeUrl);
    expect(url.searchParams.get("client_id")).toBe(FAKE_STRAVA_CLIENT.id);
    expect(url.searchParams.get("scope")).toBe("read,activity:read_all,profile:read_all");
    expect(url.searchParams.get("approval_prompt")).toBe("auto");
    expect(url.searchParams.has("code_challenge")).toBe(false);
    const audit = await listAudit(db.pool, { limit: 5 });
    expect(audit.some((a) => a.action === "sport.strava_app_saved")).toBe(true);
    expect(JSON.stringify(audit)).not.toContain(FAKE_STRAVA_CLIENT.secret);
  });

  it("refuse une autorisation sans la lecture des activités, et retire l'accès donné", async () => {
    await expect(connect("read")).rejects.toThrow(/lire tes activités/);
    expect(strava.revoked).toHaveLength(1);
    expect(await getConnector(db.pool, STRAVA_CONNECTOR_ID)).toBeUndefined();
  });

  it("branche Strava : jetons chiffrés, athlète noté, première lecture demandée", async () => {
    const result = await connect();
    expect(result).toMatchObject({ connectorId: STRAVA_CONNECTOR_ID, created: true, profile: true });
    const row = await getConnector(db.pool, STRAVA_CONNECTOR_ID);
    expect(row).toMatchObject({ kind: "strava", enabled: true, has_secrets: true, sync_interval_minutes: 30 });
    expect(row!.config).toEqual({ athleteId: "987654", scopes: ["read", "activity:read_all", "profile:read_all"] });
    expect(row!.sync_requested_at).not.toBeNull();
    // Aucun PKCE envoyé à Strava, et les jetons ne sont jamais en clair en base.
    expect(strava.tokenRequests.at(-1)).not.toHaveProperty("code_verifier");
    const stored = (await db.pool.query<{ secrets_encrypted: string }>(`SELECT secrets_encrypted FROM connectors WHERE id = 'strava'`))
      .rows[0]!;
    expect(stored.secrets_encrypted).not.toMatch(/access-|refresh-/);
    expect((await stravaStatus(db.pool)).appConfigured).toBe(true);
  });
});

describe("synchronisation : affichage seulement, 7 jours au plus", () => {
  it("garde les activités des 7 derniers jours et le matériel, sans créer d'élément", async () => {
    const outcome = await sync();
    expect(outcome.status).toBe("ok");
    const activities = await listStravaActivities(db.pool);
    expect(activities.map((a) => a.name)).toEqual(["Course fictive", "Sortie fictive du matin"]);
    expect(activities[1]).toMatchObject({ id: "9000000001", distanceM: 42_000, kudos: 7, gearId: "b111", sportType: "Ride" });
    expect((await listStravaGear(db.pool)).map((g) => [g.id, g.kind, g.distanceM])).toEqual([
      ["b111", "bike", 1_234_000],
      ["g222", "shoes", 456_000],
    ]);
    const items = await db.pool.query(`SELECT 1 FROM items`);
    expect(items.rowCount).toBe(0);
    // Le journal d'événements ne garde que des nombres : aucun nom d'activité.
    expect(JSON.stringify(await listEvents(db.pool, { limit: 50 }))).not.toContain("fictive");
  });

  it("ne relit le matériel qu'une fois par jour et renouvelle le jeton expiré", async () => {
    const before = strava.requests.filter((r) => r.path === "/api/v3/athlete").length;
    await sync();
    expect(strava.requests.filter((r) => r.path === "/api/v3/athlete").length).toBe(before);
    // Jeton d'accès refusé (expiré côté Strava) : renouvelé au prochain passage grâce à l'heure de fin dépassée.
    const later = new Date(Date.now() + 7 * 3_600_000);
    strava.validAccessTokens.clear();
    const outcome = await sync(later);
    expect(outcome.status).toBe("ok");
    expect(strava.tokenRequests.at(-1)).toMatchObject({ grant_type: "refresh_token", client_id: FAKE_STRAVA_CLIENT.id });
  });

  it("purge ce qui a plus de 7 jours, même sans synchronisation", async () => {
    const inEightDays = new Date(Date.now() + 8 * 86_400_000);
    const purged = await purgeStravaCache(db.pool, inEightDays);
    expect(purged.activities).toBe(2);
    expect(purged.gear).toBe(2);
    expect(await listStravaActivities(db.pool, inEightDays)).toEqual([]);
  });

  it("passe « à réautoriser » quand Strava refuse le jeton", async () => {
    strava.validRefreshTokens.clear();
    strava.validAccessTokens.clear();
    const outcome = await sync(new Date(Date.now() + 14 * 3_600_000));
    expect(outcome.status).toBe("error");
    expect((await getConnector(db.pool, STRAVA_CONNECTOR_ID))!.status).toBe("needs_auth");
  });

  it("un 429 de Strava est une panne passagère, pas un débranchement", async () => {
    await connect();
    strava.rateLimitNext = true;
    const outcome = await sync();
    expect(outcome.status).toBe("error");
    expect((await getConnector(db.pool, STRAVA_CONNECTOR_ID))!.last_error).toMatch(/trop de requêtes/);
    expect((await sync()).status).toBe("ok");
  });
});

describe("débranchement", () => {
  it("retire l'accès chez Strava, efface le connecteur et tout le cache", async () => {
    expect((await listStravaActivities(db.pool)).length).toBeGreaterThan(0);
    const revokedBefore = strava.revoked.length;
    const result = await disconnectStrava(db.pool, keyring, "owner", {}, deps());
    expect(result.revoked).toBe(true);
    expect(strava.revoked.length).toBe(revokedBefore + 1);
    expect(await getConnector(db.pool, STRAVA_CONNECTOR_ID)).toBeUndefined();
    expect((await db.pool.query(`SELECT 1 FROM strava_activities UNION ALL SELECT 1 FROM strava_gear`)).rowCount).toBe(0);
    const audit = await listAudit(db.pool, { limit: 10 });
    expect(audit.find((a) => a.action === "sport.strava_disconnected")?.details).toEqual({ revoked: true });
    expect(JSON.stringify(audit)).not.toMatch(/access-|refresh-/);
  });
});
