import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runAction } from "@/actions/run";
import { createGoogleRoutesClient } from "@/connectors/google-routes";
import {
  connectRoutes,
  disconnectRoutes,
  estimateRoute,
  listEstimates,
  routesStatus,
  type RouteSourceFactory,
} from "@/domains/calendar/routes";
import { generateKey, parseKeyring } from "@/lib/crypto/field-encryption";
import { createTestDatabase, type TestDatabase } from "../support/database";
import { FAKE_ROUTES_KEY, FakeGoogleRoutes } from "../support/fake-google-routes";

/** Itinéraires Google (ADR 0086), contre une vraie base et une fausse API : la clé, le quota, les estimations. */
let db: TestDatabase;
let google: FakeGoogleRoutes;
let create: RouteSourceFactory;
const keyring = parseKeyring(`test:${generateKey()}`);
const owner = { kind: "owner" } as const;
const today = "2027-01-04";
const now = new Date("2027-01-04T08:00:00Z");
let home = "";
let work = "";
let gym = "";
const estimate = (fromPlaceId: string, toPlaceId: string, mode: "transit" | "bike" | "walk" | "car", at = now, day = today) =>
  estimateRoute(db.pool, keyring, { fromPlaceId, toPlaceId, mode }, "owner", at, day, create);

beforeAll(async () => {
  db = await createTestDatabase("itineraires_google");
  google = await new FakeGoogleRoutes().start();
  create = (apiKey) => createGoogleRoutesClient({ apiKey, baseUrl: google.url });
  const place = async (name: string, address: string | null) =>
    (await runAction(db.pool, owner, "calendar.place.create", { name, address })).id;
  home = await place("Domicile (test)", "1 rue de l'Exemple, 1000 Bruxelles");
  work = await place("Bureau (test)", "2 avenue Témoin, 1050 Bruxelles");
  gym = await place("Salle (test)", null);
});
afterAll(async () => {
  await google?.stop();
  await db?.drop();
});

describe("branchement", () => {
  it("rien ne part sans clé branchée", async () => {
    await expect(estimate(home, work, "transit")).rejects.toMatchObject({ code: "CONFLICT" });
    expect(google.requests).toHaveLength(0);
  });

  it("une clé refusée n'est pas gardée ; l'essai n'envoie aucune adresse d'Alex", async () => {
    await expect(
      connectRoutes(db.pool, keyring, { apiKey: "une-mauvaise-cle-de-vingt-caracteres" }, "owner", today, create),
    ).rejects.toMatchObject({ code: "INVALID_INPUT" });
    expect((await routesStatus(db.pool, today)).connected).toBe(false);
    expect(JSON.stringify(google.requests[0]!.body)).not.toContain("Exemple");
    expect(google.requests[0]!.fieldMask).toBe("routes.duration,routes.distanceMeters");
  });

  it("une bonne clé est gardée chiffrée, avec son quota ; l'essai compte", async () => {
    await connectRoutes(db.pool, keyring, { apiKey: FAKE_ROUTES_KEY, monthlyQuota: 5 }, "owner", today, create);
    expect(await routesStatus(db.pool, today)).toMatchObject({ connected: true, monthlyQuota: 5, callsThisMonth: 2 });
    const stored = (await db.pool.query<{ k: string }>(`SELECT api_key_encrypted AS k FROM route_settings`)).rows[0]!.k;
    expect(stored).not.toContain(FAKE_ROUTES_KEY);
    const trail = await db.pool.query<{ details: unknown }>(`SELECT details FROM audit_log WHERE action = 'calendar.routes_connected'`);
    expect(JSON.stringify(trail.rows)).not.toContain(FAKE_ROUTES_KEY);
  });
});

describe("estimations", () => {
  it("un trajet estimé est gardé ; le redemander ne rappelle pas Google", async () => {
    const before = google.requests.length;
    const first = await estimate(home, work, "transit");
    expect(first).toMatchObject({ cached: false, estimate: { seconds: 27 * 60, meters: 6200 } });
    expect(google.requests.at(-1)!.body).toMatchObject({
      origin: { address: "1 rue de l'Exemple, 1000 Bruxelles" },
      destination: { address: "2 avenue Témoin, 1050 Bruxelles" },
      travelMode: "TRANSIT",
    });
    // Pas de trafic en direct demandé pour les transports : l'appel reste « Essentials ».
    expect(google.requests.at(-1)!.body).not.toHaveProperty("routingPreference");
    expect(await estimate(home, work, "transit")).toMatchObject({ cached: true });
    expect(google.requests.length).toBe(before + 1);
    // Trente jours plus tard, l'estimation est redemandée.
    const later = new Date(now.getTime() + 31 * 86_400_000);
    expect(await estimate(home, work, "transit", later, "2027-02-04")).toMatchObject({ cached: false });
    expect(await listEstimates(db.pool)).toHaveLength(1);
  });

  it("en voiture, sans trafic en direct ; un lieu sans adresse est refusé sans appel", async () => {
    const before = google.requests.length;
    expect((await estimate(work, home, "car")).estimate?.seconds).toBe(14 * 60);
    expect(google.requests.at(-1)!.body).toMatchObject({ travelMode: "DRIVE", routingPreference: "TRAFFIC_UNAWARE" });
    await expect(estimate(home, gym, "walk")).rejects.toMatchObject({ code: "INVALID_INPUT" });
    await expect(estimate(home, home, "walk")).rejects.toMatchObject({ code: "INVALID_INPUT" });
    expect(google.requests.length).toBe(before + 1);
  });

  it("le quota du mois arrête les appels ; le mois suivant repart de zéro", async () => {
    // Janvier : 2 essais de clé, 1 transports, 1 voiture = 4 ; le cinquième passe, le sixième est refusé.
    expect((await estimate(home, work, "bike")).estimate?.seconds).toBe(19 * 60);
    const before = google.requests.length;
    await expect(estimate(home, work, "walk")).rejects.toMatchObject({ code: "RATE_LIMITED" });
    expect(google.requests.length).toBe(before);
    expect((await routesStatus(db.pool, today)).callsThisMonth).toBe(5);
    expect((await estimate(home, work, "walk", now, "2027-03-01")).estimate?.seconds).toBe(58 * 60);
  });

  it("une panne ou une limite de Google se dit sans détail ; aucun itinéraire n'est pas une erreur", async () => {
    google.down = true;
    await expect(estimate(work, home, "bike", now, "2027-03-01")).rejects.toMatchObject({ code: "UNAVAILABLE" });
    google.down = false;
    google.limited = true;
    await expect(estimate(work, home, "bike", now, "2027-03-01")).rejects.toMatchObject({ code: "RATE_LIMITED" });
    google.limited = false;
    await runAction(db.pool, owner, "calendar.place.update", { id: work, patch: { address: "adresse introuvable" } });
    expect(await estimate(work, home, "bike", now, "2027-03-01")).toEqual({ estimate: null, cached: false });
  });

  it("les événements ne portent ni adresse ni durée ; débrancher efface la clé et garde les estimations", async () => {
    const events = await db.pool.query<{ payload: unknown }>(`SELECT payload FROM events WHERE type = 'calendar.routes_changed'`);
    expect(new Set(events.rows.map((r) => JSON.stringify(r.payload)))).toEqual(
      new Set(['{"action":"connected"}', '{"action":"estimated"}']),
    );
    await disconnectRoutes(db.pool, "owner");
    expect((await db.pool.query(`SELECT 1 FROM route_settings`)).rowCount).toBe(0);
    expect((await listEstimates(db.pool)).length).toBeGreaterThan(0);
    await expect(disconnectRoutes(db.pool, "owner")).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(estimate(work, home, "walk", now, "2027-03-01")).rejects.toMatchObject({ code: "CONFLICT" });
  });
});
