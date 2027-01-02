import { z } from "zod";
import { audit, type Actor } from "../../lib/audit/audit";
import { decryptField, encryptField, type Keyring } from "../../lib/crypto/field-encryption";
import { withTransaction, type Pool, type Queryable } from "../../lib/db";
import { AppError } from "../../lib/errors";
import { emitEvent } from "../../lib/events/events";

/**
 * Itinéraires d'un fournisseur extérieur (lot 2 de « Trajets et lieux », ADR 0086) : la durée estimée entre deux
 * lieux fréquents, pour un trajet qu'Alex n'a pas encore mesuré, ou pour comparer avec sa durée réelle.
 *
 * Rien ne part tant qu'Alex n'a pas branché sa clé. Chaque appel est compté ; au-delà du quota du mois, SYLAS
 * refuse d'appeler. Une estimation est gardée trente jours : la redemander plus tôt ne rappelle pas Google.
 * Le cœur ne connaît pas Google : il reçoit une `RouteSource` (src/connectors/google-routes.ts).
 */
export const ROUTE_MODES = ["transit", "bike", "walk", "car"] as const;
export type RouteMode = (typeof ROUTE_MODES)[number];

export type RouteSource = {
  /** null : aucun itinéraire entre ces deux adresses pour ce moyen. */
  estimate(input: { origin: string; destination: string; mode: RouteMode }): Promise<{ seconds: number; meters: number | null } | null>;
};
export type RouteSourceFactory = (apiKey: string) => RouteSource;

/** Quota proposé : largement assez pour un usage personnel, très loin du palier gratuit (docs/VEILLE-LEGALE.md). */
export const DEFAULT_MONTHLY_QUOTA = 300;
/**
 * Palier gratuit mensuel de Google pour un appel « Essentials » de l'API Routes, relevé le 2 janvier 2027
 * (repère de contrat : docs/VEILLE-LEGALE.md, relu chaque janvier).
 */
export const FREE_MONTHLY_CALLS = 10_000;
/** Plafond du réglage : sous ce palier, pour ne jamais rien payer. La migration porte la même borne. */
export const MAX_MONTHLY_QUOTA = 9000;
export const ESTIMATE_TTL_DAYS = 30;
const KEY_CONTEXT = "route_settings.api_key";
/** Deux adresses publiques de Bruxelles pour essayer une clé : aucune adresse d'Alex ne part à cet essai. */
const TRIAL = { origin: "Grand-Place, 1000 Bruxelles, Belgique", destination: "Atomium, 1020 Bruxelles, Belgique", mode: "walk" } as const;

export const routesConnectSchema = z.object({
  apiKey: z.string().trim().min(20).max(200),
  monthlyQuota: z.number().int().min(1).max(MAX_MONTHLY_QUOTA).default(DEFAULT_MONTHLY_QUOTA),
});

type Meta = { ipAddress?: string | null; userAgent?: string | null };
type SourceError = Error & { reason?: "auth" | "quota" | "unavailable" };

const monthOf = (today: string) => `${today.slice(0, 7)}-01`;

/** Compte un appel du mois, sauf si le quota est atteint. Le compteur ne recule jamais : un appel raté a coûté aussi. */
async function reserveCall(db: Queryable, today: string, quota: number): Promise<boolean> {
  const reserved = await db.query(
    `INSERT INTO route_calls (month, calls) VALUES ($1, 1)
     ON CONFLICT (month) DO UPDATE SET calls = route_calls.calls + 1 WHERE route_calls.calls < $2
     RETURNING calls`,
    [monthOf(today), quota],
  );
  return Boolean(reserved.rowCount);
}

function refuse(error: unknown): never {
  const reason = (error as SourceError).reason;
  if (reason === "auth")
    throw new AppError("INVALID_INPUT", "Google refuse cette clé : vérifie qu'elle est active et que l'API Routes est activée");
  if (reason === "quota") throw new AppError("RATE_LIMITED", "Google limite les appels pour le moment : réessaie plus tard");
  throw new AppError("UNAVAILABLE", "Google ne répond pas : réessaie dans quelques minutes");
}

/** Branche la clé après l'avoir essayée (un appel, compté). La clé est gardée chiffrée. */
export async function connectRoutes(
  pool: Pool,
  keyring: Keyring,
  input: z.input<typeof routesConnectSchema>,
  actor: Actor,
  today: string,
  create: RouteSourceFactory,
  meta: Meta = {},
): Promise<void> {
  const data = routesConnectSchema.parse(input);
  if (!(await reserveCall(pool, today, data.monthlyQuota))) {
    throw new AppError("RATE_LIMITED", "le quota de ce mois est déjà atteint : augmente-le ou attends le mois prochain");
  }
  await create(data.apiKey).estimate(TRIAL).catch(refuse);
  await withTransaction(pool, async (client) => {
    await client.query(
      `INSERT INTO route_settings (api_key_encrypted, monthly_quota) VALUES ($1, $2)
       ON CONFLICT (id) DO UPDATE SET api_key_encrypted = EXCLUDED.api_key_encrypted, monthly_quota = EXCLUDED.monthly_quota, connected_at = now()`,
      [encryptField(keyring, data.apiKey, KEY_CONTEXT), data.monthlyQuota],
    );
    await emitEvent(client, { type: "calendar.routes_changed", actor, payload: { action: "connected" } });
    await audit(client, { actor, action: "calendar.routes_connected", details: { monthlyQuota: data.monthlyQuota }, ...meta });
  });
}

/** Débranche : la clé est effacée, plus rien ne part. Les estimations déjà reçues restent, avec leur date. */
export async function disconnectRoutes(db: Queryable, actor: Actor, meta: Meta = {}): Promise<void> {
  await withTransaction(db, async (client) => {
    const removed = await client.query(`DELETE FROM route_settings`);
    if (!removed.rowCount) throw new AppError("NOT_FOUND", "les itinéraires Google ne sont pas branchés");
    await emitEvent(client, { type: "calendar.routes_changed", actor, payload: { action: "disconnected" } });
    await audit(client, { actor, action: "calendar.routes_disconnected", ...meta });
  });
}

export type RoutesStatus = { connected: boolean; monthlyQuota: number | null; callsThisMonth: number; connectedAt: Date | null };

export async function routesStatus(db: Queryable, today: string): Promise<RoutesStatus> {
  const settings = (await db.query<{ monthly_quota: number; connected_at: Date }>(`SELECT monthly_quota, connected_at FROM route_settings`))
    .rows[0];
  const calls = (await db.query<{ calls: number }>(`SELECT calls FROM route_calls WHERE month = $1`, [monthOf(today)])).rows[0]?.calls ?? 0;
  return {
    connected: Boolean(settings),
    monthlyQuota: settings?.monthly_quota ?? null,
    callsThisMonth: calls,
    connectedAt: settings?.connected_at ?? null,
  };
}

export const routeEstimateSchema = z.object({ fromPlaceId: z.uuid(), toPlaceId: z.uuid(), mode: z.enum(ROUTE_MODES) });

export type RouteEstimate = {
  fromPlaceId: string;
  toPlaceId: string;
  mode: RouteMode;
  seconds: number;
  meters: number | null;
  fetchedAt: Date;
};

export type EstimateResult = { estimate: RouteEstimate | null; cached: boolean };

/**
 * Estime un trajet entre deux lieux qui ont une adresse. Une estimation de moins de trente jours est rendue sans
 * appel. Sinon : un appel compté, puis l'estimation gardée. `estimate: null` : Google ne trouve aucun itinéraire.
 */
export async function estimateRoute(
  pool: Pool,
  keyring: Keyring,
  input: z.input<typeof routeEstimateSchema>,
  actor: Actor,
  now: Date,
  today: string,
  create: RouteSourceFactory,
): Promise<EstimateResult> {
  const data = routeEstimateSchema.parse(input);
  if (data.fromPlaceId === data.toPlaceId) throw new AppError("INVALID_INPUT", "le départ et l'arrivée sont le même lieu");
  const places = (
    await pool.query<{ id: string; address: string | null }>(
      `SELECT id, address FROM frequent_places WHERE id = ANY($1::uuid[]) AND archived_at IS NULL`,
      [[data.fromPlaceId, data.toPlaceId]],
    )
  ).rows;
  const origin = places.find((p) => p.id === data.fromPlaceId);
  const destination = places.find((p) => p.id === data.toPlaceId);
  if (!origin || !destination) throw new AppError("NOT_FOUND", "lieu introuvable");
  if (!origin.address || !destination.address) throw new AppError("INVALID_INPUT", "les deux lieux doivent avoir une adresse");

  const known = (await listEstimates(pool)).find(
    (e) => e.fromPlaceId === data.fromPlaceId && e.toPlaceId === data.toPlaceId && e.mode === data.mode,
  );
  if (known && now.getTime() - known.fetchedAt.getTime() < ESTIMATE_TTL_DAYS * 86_400_000) return { estimate: known, cached: true };

  const settings = (
    await pool.query<{ api_key_encrypted: string; monthly_quota: number }>(`SELECT api_key_encrypted, monthly_quota FROM route_settings`)
  ).rows[0];
  if (!settings) throw new AppError("CONFLICT", "les itinéraires Google ne sont pas branchés");
  if (!(await reserveCall(pool, today, settings.monthly_quota))) {
    throw new AppError("RATE_LIMITED", `quota du mois atteint (${settings.monthly_quota} appels) : plus aucun appel à Google ce mois-ci`);
  }
  const found = await create(decryptField(keyring, settings.api_key_encrypted, KEY_CONTEXT))
    .estimate({ origin: origin.address, destination: destination.address, mode: data.mode })
    .catch(refuse);
  if (!found) return { estimate: null, cached: false };
  await withTransaction(pool, async (client) => {
    await client.query(
      `INSERT INTO route_estimates (from_place_id, to_place_id, mode, seconds, meters, fetched_at) VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (from_place_id, to_place_id, mode) DO UPDATE SET seconds = EXCLUDED.seconds, meters = EXCLUDED.meters, fetched_at = EXCLUDED.fetched_at`,
      [data.fromPlaceId, data.toPlaceId, data.mode, found.seconds, found.meters, now],
    );
    await emitEvent(client, { type: "calendar.routes_changed", actor, payload: { action: "estimated" } });
  });
  return { estimate: { ...data, seconds: found.seconds, meters: found.meters, fetchedAt: now }, cached: false };
}

/** Les estimations gardées entre des lieux encore dans la liste, les plus récentes d'abord. */
export async function listEstimates(db: Queryable): Promise<RouteEstimate[]> {
  const { rows } = await db.query<{
    from_place_id: string;
    to_place_id: string;
    mode: RouteMode;
    seconds: number;
    meters: number | null;
    fetched_at: Date;
  }>(
    `SELECT e.from_place_id, e.to_place_id, e.mode, e.seconds, e.meters, e.fetched_at
       FROM route_estimates e
       JOIN frequent_places f ON f.id = e.from_place_id AND f.archived_at IS NULL
       JOIN frequent_places t ON t.id = e.to_place_id AND t.archived_at IS NULL
      ORDER BY e.fetched_at DESC`,
  );
  return rows.map((r) => ({
    fromPlaceId: r.from_place_id,
    toPlaceId: r.to_place_id,
    mode: r.mode,
    seconds: r.seconds,
    meters: r.meters,
    fetchedAt: r.fetched_at,
  }));
}

/** « 6,2 km », « 850 m ». */
export function formatDistance(meters: number): string {
  return meters < 1000 ? `${meters} m` : `${(meters / 1000).toFixed(1).replace(".", ",")} km`;
}
