import { z } from "zod";
import { withTransaction, type Queryable } from "../../lib/db";
import { audit, type Actor } from "../../lib/audit/audit";
import { AppError } from "../../lib/errors";
import { emitEvent } from "../../lib/events/events";
import { archiveItem, createItem, updateItem } from "../../lib/items/items";
import { linkItems } from "../../lib/items/links";
import {
  LISTING_STATUS_IDS,
  RESILIENCE_IDS,
  SETTLEMENT_IDS,
  listingScore,
  surfaceLabel,
  type Criteria,
  type ListingStatus,
  type Resilience,
  type Settlement,
} from "./format";
import { homeContextId } from "./spaces";

/**
 * Recherche de terrain (lot 7, ADR 0033).
 *
 * Les alertes mail des sites immobiliers (expéditeurs choisis dans les
 * critères) sont lues par Claude Haiku SANS OUTIL : il n'en tire que des
 * annonces (adresse, commune, prix, surface), validées par un schéma. Chaque
 * annonce devient un élément `land_listing`, sans doublon par adresse web.
 * Isolement, accès et risques climatiques ne s'inventent pas : Alex les note
 * de 1 à 5 après avoir regardé, et la note sur 100 en tient compte.
 */
export type LandCriteria = Criteria & { alertSenders: string[] };

export type Listing = {
  id: string;
  title: string;
  notes: string | null;
  url: string | null;
  site: string | null;
  locality: string | null;
  priceCents: number | null;
  surfaceM2: number | null;
  status: ListingStatus;
  isolation: number | null;
  access: number | null;
  climate: number | null;
  source: "manual" | "mail" | "notion";
  mailItemId: string | null;
  country: string | null;
  resilientTo: Resilience[];
  distance: string | null;
  settlement: Settlement | null;
  createdAt: Date;
  score: number | null;
  known: number;
};

export async function getCriteria(db: Queryable): Promise<LandCriteria> {
  const row = (
    await db.query<{ max_price_cents: string | null; min_surface_m2: number | null; alert_senders: string[] }>(
      `SELECT max_price_cents::text, min_surface_m2, alert_senders FROM land_criteria WHERE id`,
    )
  ).rows[0];
  return {
    maxPriceCents: row?.max_price_cents ? Number(row.max_price_cents) : null,
    minSurfaceM2: row?.min_surface_m2 ?? null,
    alertSenders: row?.alert_senders ?? [],
  };
}

const domain = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^(?=.{3,120}$)([a-z0-9-]+\.)+[a-z]{2,}$/, "domaine attendu (immoweb.be)");

export const criteriaSchema = z.object({
  maxPrice: z.number().positive().max(100_000_000).nullable(),
  minSurface: z.number().int().positive().max(100_000_000).nullable(),
  alertSenders: z.array(domain).max(30),
});

export async function saveCriteria(db: Queryable, input: z.input<typeof criteriaSchema>, actor: Actor): Promise<void> {
  const data = criteriaSchema.parse(input);
  await withTransaction(db, async (client) => {
    await client.query(
      `INSERT INTO land_criteria (id, max_price_cents, min_surface_m2, alert_senders, updated_at) VALUES (true, $1, $2, $3, now())
       ON CONFLICT (id) DO UPDATE SET max_price_cents = $1, min_surface_m2 = $2, alert_senders = $3, updated_at = now()`,
      [data.maxPrice === null ? null : Math.round(data.maxPrice * 100), data.minSurface, [...new Set(data.alertSenders)]],
    );
    await audit(client, { actor, action: "homestead.criteria_saved", details: { senders: data.alertSenders.length } });
  });
}

/** Le domaine d'une adresse d'expéditeur correspond-il à un site suivi (sous-domaines compris) ? */
export function isAlertSender(address: string | null | undefined, senders: string[]): boolean {
  const host = address?.toLowerCase().split("@")[1]?.trim();
  if (!host) return false;
  return senders.some((d) => host === d || host.endsWith(`.${d}`));
}

type ListingRow = {
  item_id: string;
  title: string;
  summary: string | null;
  url: string | null;
  site: string | null;
  locality: string | null;
  price_cents: string | null;
  surface_m2: number | null;
  status: ListingStatus;
  isolation: number | null;
  access: number | null;
  climate: number | null;
  source: "manual" | "mail" | "notion";
  mail_item_id: string | null;
  country: string | null;
  resilient_to: Resilience[];
  distance: string | null;
  settlement: Settlement | null;
  created_at: Date;
};

const SELECT = `SELECT l.item_id, i.title, i.summary, l.url, l.site, l.locality, l.price_cents::text, l.surface_m2, l.status, l.isolation,
                       l.access, l.climate, l.source, l.mail_item_id, l.country, l.resilient_to, l.distance, l.settlement, i.created_at
                  FROM land_listings l JOIN items i ON i.id = l.item_id`;

function toListing(r: ListingRow, criteria: Criteria): Listing {
  const listing = {
    id: r.item_id,
    title: r.title,
    notes: r.summary,
    url: r.url,
    site: r.site,
    locality: r.locality,
    priceCents: r.price_cents === null ? null : Number(r.price_cents),
    surfaceM2: r.surface_m2,
    status: r.status,
    isolation: r.isolation,
    access: r.access,
    climate: r.climate,
    source: r.source,
    mailItemId: r.mail_item_id,
    country: r.country,
    resilientTo: r.resilient_to,
    distance: r.distance,
    settlement: r.settlement,
    createdAt: r.created_at,
  };
  const { score, known } = listingScore(listing, criteria);
  return { ...listing, score, known };
}

/** Annonces (sans les écartées, sauf demande), les mieux notées d'abord. */
export async function listListings(db: Queryable, options: { includeRejected?: boolean } = {}): Promise<Listing[]> {
  const criteria = await getCriteria(db);
  const rows = (
    await db.query<ListingRow>(`${SELECT} WHERE i.archived_at IS NULL AND ($1 OR l.status <> 'rejected') ORDER BY i.created_at DESC`, [
      options.includeRejected ?? false,
    ])
  ).rows;
  return rows
    .map((r) => toListing(r, criteria))
    .sort((a, b) => (b.status === "favorite" ? 1 : 0) - (a.status === "favorite" ? 1 : 0) || (b.score ?? -1) - (a.score ?? -1));
}

const rating = z.number().int().min(1).max(5).nullish();
const httpUrl = z
  .url()
  .max(1000)
  .refine((u) => /^https?:\/\//.test(u), "adresse web attendue");

export const listingInputSchema = z.object({
  title: z.string().trim().min(1).max(300).optional(),
  url: httpUrl.nullish(),
  site: z.string().trim().max(120).nullish(),
  locality: z.string().trim().max(160).nullish(),
  price: z.number().min(0).max(1_000_000_000).nullish(),
  surfaceM2: z.number().int().min(1).max(100_000_000).nullish(),
  notes: z
    .string()
    .trim()
    .max(5000)
    .nullish()
    .transform((v) => v || null),
  country: z
    .string()
    .trim()
    .max(80)
    .nullish()
    .transform((v) => v || null),
  resilientTo: z.array(z.enum(RESILIENCE_IDS)).max(RESILIENCE_IDS.length).optional(),
  distance: z
    .string()
    .trim()
    .max(200)
    .nullish()
    .transform((v) => v || null),
  settlement: z.enum(SETTLEMENT_IDS).nullish(),
});

export const listingPatchSchema = listingInputSchema
  .extend({ status: z.enum(LISTING_STATUS_IDS).optional(), isolation: rating, access: rating, climate: rating })
  .partial()
  .refine((p) => Object.keys(p).length > 0, "rien à modifier");

function defaultTitle(data: { locality?: string | null; surfaceM2?: number | null; site?: string | null }): string {
  const parts = ["Terrain", data.surfaceM2 ? surfaceLabel(data.surfaceM2) : null, data.locality ? `à ${data.locality}` : null].filter(
    Boolean,
  );
  return parts.join(" ") || "Terrain";
}

/** Crée une annonce ; avec une adresse web déjà connue, rend l'annonce existante (`created: false`). */
export async function createListing(
  db: Queryable,
  input: z.input<typeof listingInputSchema>,
  actor: Actor,
  options: { mailItemId?: string | null; externalId?: string; status?: ListingStatus } = {},
): Promise<{ id: string; created: boolean }> {
  const data = listingInputSchema.parse(input);
  return withTransaction(db, async (client) => {
    if (data.url) {
      await client.query(`SELECT pg_advisory_xact_lock(hashtext('land-listing:' || $1))`, [data.url]);
      const existing = (await client.query<{ item_id: string }>(`SELECT item_id FROM land_listings WHERE url = $1`, [data.url])).rows[0];
      if (existing) return { id: existing.item_id, created: false };
    }
    const source = options.mailItemId ? "mail" : options.externalId ? "notion" : "manual";
    const item = await createItem(
      client,
      {
        kind: "land_listing",
        title: data.title ?? defaultTitle(data),
        summary: data.notes,
        contextId: await homeContextId(client),
        ...(options.externalId ? { source: "notion", externalId: options.externalId } : {}),
      },
      actor,
    );
    await client.query(
      `INSERT INTO land_listings (item_id, url, site, locality, price_cents, surface_m2, mail_item_id, source, status, country, resilient_to,
                                  distance, settlement)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
      [
        item.id,
        data.url ?? null,
        data.site ?? null,
        data.locality ?? null,
        data.price === null || data.price === undefined ? null : Math.round(data.price * 100),
        data.surfaceM2 ?? null,
        options.mailItemId ?? null,
        source,
        options.status ?? "new",
        data.country ?? null,
        data.resilientTo ?? [],
        data.distance ?? null,
        data.settlement ?? null,
      ],
    );
    if (options.mailItemId) await linkItems(client, { fromItemId: item.id, toItemId: options.mailItemId, relation: "created_from" }, actor);
    await emitEvent(client, {
      type: "homestead.listing_added",
      actor,
      itemId: item.id,
      payload: { source },
    });
    return { id: item.id, created: true };
  });
}

export async function updateListing(db: Queryable, id: string, patch: z.input<typeof listingPatchSchema>, actor: Actor): Promise<void> {
  const data = listingPatchSchema.parse(patch);
  await withTransaction(db, async (client) => {
    const current = (await client.query<ListingRow>(`${SELECT} WHERE i.archived_at IS NULL AND l.item_id = $1 FOR UPDATE OF l`, [id]))
      .rows[0];
    if (!current) throw new AppError("NOT_FOUND", "annonce introuvable");
    if (data.title || data.notes !== undefined) {
      await updateItem(
        client,
        id,
        { ...(data.title ? { title: data.title } : {}), ...(data.notes !== undefined ? { summary: data.notes } : {}) },
        actor,
      );
    }
    const pick = <K extends keyof typeof data>(key: K, fallback: unknown) => (data[key] === undefined ? fallback : data[key]);
    await client.query(
      `UPDATE land_listings SET url = $2, site = $3, locality = $4, price_cents = $5, surface_m2 = $6, status = $7, isolation = $8, access = $9,
              climate = $10, country = $11, resilient_to = $12, distance = $13, settlement = $14 WHERE item_id = $1`,
      [
        id,
        pick("url", current.url) ?? null,
        pick("site", current.site) ?? null,
        pick("locality", current.locality) ?? null,
        data.price === undefined ? current.price_cents : data.price === null ? null : Math.round(data.price * 100),
        pick("surfaceM2", current.surface_m2) ?? null,
        pick("status", current.status),
        pick("isolation", current.isolation) ?? null,
        pick("access", current.access) ?? null,
        pick("climate", current.climate) ?? null,
        pick("country", current.country) ?? null,
        pick("resilientTo", current.resilient_to) ?? [],
        pick("distance", current.distance) ?? null,
        pick("settlement", current.settlement) ?? null,
      ],
    );
    if (data.status && data.status !== current.status) {
      await emitEvent(client, { type: "homestead.listing_rated", actor, itemId: id, payload: { status: data.status } });
    }
  });
}

export async function removeListing(db: Queryable, id: string, actor: Actor): Promise<void> {
  await withTransaction(db, async (client) => {
    const found = await client.query(`${SELECT} WHERE i.archived_at IS NULL AND l.item_id = $1`, [id]);
    if (!found.rowCount) throw new AppError("NOT_FOUND", "annonce introuvable");
    await archiveItem(client, id, actor);
    await audit(client, { actor, action: "homestead.listing_removed", target: id });
  });
}

// ── File de lecture des alertes ──────────────────────────────────────────

export const MAX_LAND_ATTEMPTS = 5;

export async function queueLandRead(db: Queryable, mailItemId: string): Promise<boolean> {
  const inserted = await db.query(`INSERT INTO land_extractions (mail_item_id) VALUES ($1) ON CONFLICT DO NOTHING`, [mailItemId]);
  return Boolean(inserted.rowCount);
}

export async function pendingLandReads(db: Queryable, limit = 10): Promise<string[]> {
  return (
    await db.query<{ mail_item_id: string }>(
      `SELECT mail_item_id FROM land_extractions WHERE status = 'pending' ORDER BY created_at LIMIT $1`,
      [limit],
    )
  ).rows.map((r) => r.mail_item_id);
}

export type LandReadOutcome = { status: "done"; listings: number } | { status: "empty" } | { status: "retry" | "failed"; error: string };

export async function recordLandRead(db: Queryable, mailItemId: string, outcome: LandReadOutcome): Promise<void> {
  if (outcome.status === "retry") {
    await db.query(
      `UPDATE land_extractions SET attempts = attempts + 1, error = $2,
              status = CASE WHEN attempts + 1 >= $3 THEN 'failed' ELSE 'pending' END WHERE mail_item_id = $1`,
      [mailItemId, outcome.error.slice(0, 300), MAX_LAND_ATTEMPTS],
    );
    return;
  }
  await db.query(`UPDATE land_extractions SET status = $2, listings = $3, error = $4 WHERE mail_item_id = $1`, [
    mailItemId,
    outcome.status,
    outcome.status === "done" ? outcome.listings : 0,
    outcome.status === "failed" ? outcome.error.slice(0, 300) : null,
  ]);
}
