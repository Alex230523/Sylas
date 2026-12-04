import { z } from "zod";
import { withTransaction, type Queryable } from "../../lib/db";
import { audit, type Actor } from "../../lib/audit/audit";
import { AppError } from "../../lib/errors";
import { emitEvent } from "../../lib/events/events";
import { archiveItem, createItem, updateItem } from "../../lib/items/items";
import { sniffImage, type ImageType } from "../inventory/format";
import {
  FIND_KIND_IDS,
  FIND_STATUS_IDS,
  FIND_THEME_IDS,
  SORTED_STATUS_IDS,
  cleanUrl,
  provisionalTitle,
  siteOf,
  splitInput,
  type FindKind,
  type FindStatus,
  type FindTheme,
} from "./finds-format";
import { homeContextId } from "./spaces";

/**
 * Trouvailles du Homestead (lot 11, ADR 0038) : équipements, idées et liens
 * utiles. Chaque trouvaille est un élément `homestead_find` (la recherche
 * globale la trouve) avec sa fiche dans `homestead_finds`.
 *
 * Deux façons d'en créer une :
 * - `captureFind` : un geste rapide (champ unique, partage ou dictée de
 *   l'iPhone). Elle arrive « à trier » ; le worker lit l'aperçu du lien puis
 *   Claude propose son rangement, qu'Alex valide (`acceptProposal`) ;
 * - `createFind` : une fiche complète (formulaire, import de Notion).
 */
export type Find = {
  id: string;
  title: string;
  notes: string | null;
  kind: FindKind | null;
  status: FindStatus;
  theme: FindTheme | null;
  shelf: string | null;
  elementId: string | null;
  elementName: string | null;
  spaceId: string | null;
  spaceName: string | null;
  url: string | null;
  site: string | null;
  priceCents: number | null;
  pros: string | null;
  cons: string | null;
  capturedVia: "app" | "share" | "voice" | "notion";
  rawText: string | null;
  previewStatus: WorkStatus;
  previewTitle: string | null;
  previewDescription: string | null;
  hasImage: boolean;
  proposal: Proposal | null;
  proposalStatus: WorkStatus;
  createdAt: Date;
};

export type WorkStatus = "pending" | "done" | "failed" | "skipped";

/** Rangement proposé par Claude, gardé tel quel jusqu'à la validation d'Alex. */
export type Proposal = {
  kind: FindKind;
  theme: FindTheme;
  title: string;
  spaceId: string | null;
  elementId: string | null;
  priceCents: number | null;
  summary: string | null;
};

export const proposalSchema = z.object({
  kind: z.enum(FIND_KIND_IDS),
  theme: z.enum(FIND_THEME_IDS),
  title: z.string().trim().min(1).max(200),
  spaceId: z.uuid().nullable(),
  elementId: z.uuid().nullable(),
  priceCents: z.number().int().min(0).max(10_000_000_000).nullable(),
  summary: z.string().trim().max(500).nullable(),
});

type FindRow = {
  item_id: string;
  title: string;
  summary: string | null;
  kind: FindKind | null;
  status: FindStatus;
  theme: FindTheme | null;
  shelf: string | null;
  element_id: string | null;
  element_name: string | null;
  space_id: string | null;
  space_name: string | null;
  url: string | null;
  site: string | null;
  price_cents: string | null;
  pros: string | null;
  cons: string | null;
  captured_via: Find["capturedVia"];
  raw_text: string | null;
  preview_status: WorkStatus;
  preview_title: string | null;
  preview_description: string | null;
  has_image: boolean;
  proposal: Proposal | null;
  proposal_status: WorkStatus;
  created_at: Date;
};

// L'image n'est jamais lue avec la liste : elle a sa propre route.
const SELECT = `SELECT f.item_id, i.title, i.summary, f.kind, f.status, f.theme, f.shelf, f.element_id, ei.title AS element_name,
                       f.space_id, si.title AS space_name, f.url, f.site, f.price_cents::text, f.pros, f.cons, f.captured_via, f.raw_text,
                       f.preview_status, f.preview_title, f.preview_description, f.preview_image IS NOT NULL AS has_image,
                       f.proposal, f.proposal_status, f.created_at
                  FROM homestead_finds f
                  JOIN items i ON i.id = f.item_id
                  LEFT JOIN items ei ON ei.id = f.element_id AND ei.archived_at IS NULL
                  LEFT JOIN items si ON si.id = f.space_id AND si.archived_at IS NULL`;

function toFind(r: FindRow): Find {
  return {
    id: r.item_id,
    title: r.title,
    notes: r.summary,
    kind: r.kind,
    status: r.status,
    theme: r.theme,
    shelf: r.shelf,
    elementId: r.element_name ? r.element_id : null,
    elementName: r.element_name,
    spaceId: r.space_name ? r.space_id : null,
    spaceName: r.space_name,
    url: r.url,
    site: r.site,
    priceCents: r.price_cents === null ? null : Number(r.price_cents),
    pros: r.pros,
    cons: r.cons,
    capturedVia: r.captured_via,
    rawText: r.raw_text,
    previewStatus: r.preview_status,
    previewTitle: r.preview_title,
    previewDescription: r.preview_description,
    hasImage: r.has_image,
    proposal: r.proposal,
    proposalStatus: r.proposal_status,
    createdAt: r.created_at,
  };
}

// ── Schémas ──────────────────────────────────────────────────────────────

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => v || null);
const url = z
  .string()
  .trim()
  .max(1000)
  .nullish()
  .transform((v, ctx) => {
    if (!v) return null;
    const clean = cleanUrl(v);
    if (!clean) ctx.addIssue({ code: "custom", message: "adresse web attendue (https://…)" });
    return clean;
  });
const euros = z.number().min(0).max(100_000_000).nullish();
const cents = (value: number | null | undefined) => (value === null || value === undefined ? null : Math.round(value * 100));

/** Le champ unique, le partage ou la dictée : un lien, une phrase, ou les deux. */
export const quickAddSchema = z.object({
  input: z.string().trim().min(1, "écris une idée ou colle un lien").max(4000),
});

export const findInputSchema = z.object({
  title: z.string().trim().min(1).max(200),
  notes: optionalText(5000),
  kind: z.enum(FIND_KIND_IDS),
  status: z.enum(SORTED_STATUS_IDS).default("to_review"),
  theme: z.enum(FIND_THEME_IDS).nullish(),
  shelf: optionalText(80),
  elementId: z.uuid().nullish(),
  spaceId: z.uuid().nullish(),
  url,
  price: euros,
  pros: optionalText(2000),
  cons: optionalText(2000),
});
export const findPatchSchema = findInputSchema.partial().refine((p) => Object.keys(p).length > 0, "rien à modifier");

/** Validation d'une proposition : Alex peut corriger chaque champ en validant. */
export const acceptSchema = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  kind: z.enum(FIND_KIND_IDS).optional(),
  theme: z.enum(FIND_THEME_IDS).nullish(),
  spaceId: z.uuid().nullish(),
  elementId: z.uuid().nullish(),
  status: z.enum(SORTED_STATUS_IDS).default("to_review"),
});

export const findFilterSchema = z.object({
  q: z.string().trim().max(200).optional(),
  kind: z.enum(FIND_KIND_IDS).optional(),
  theme: z.enum(FIND_THEME_IDS).optional(),
  status: z.enum(FIND_STATUS_IDS).optional(),
  spaceId: z.uuid().optional(),
  elementId: z.uuid().optional(),
  limit: z.number().int().min(1).max(500).default(200),
});

// ── Vérifications ────────────────────────────────────────────────────────

async function checkLinks(db: Queryable, spaceId: string | null | undefined, elementId: string | null | undefined): Promise<void> {
  if (spaceId) {
    const ok = await db.query(
      `SELECT 1 FROM homestead_spaces s JOIN items i ON i.id = s.item_id WHERE s.item_id = $1 AND i.archived_at IS NULL`,
      [spaceId],
    );
    if (!ok.rowCount) throw new AppError("INVALID_INPUT", "espace inconnu");
  }
  if (elementId) {
    const ok = await db.query(
      `SELECT 1 FROM homestead_elements e JOIN items i ON i.id = e.item_id WHERE e.item_id = $1 AND i.archived_at IS NULL`,
      [elementId],
    );
    if (!ok.rowCount) throw new AppError("INVALID_INPUT", "élément inconnu");
  }
}

async function existingByUrl(db: Queryable, link: string | null): Promise<string | null> {
  if (!link) return null;
  // Deux partages simultanés du même lien : un seul passe.
  await db.query(`SELECT pg_advisory_xact_lock(hashtext('homestead-find:' || $1))`, [link]);
  return (
    (await db.query<{ item_id: string }>(`SELECT item_id FROM homestead_finds f JOIN items i ON i.id = f.item_id WHERE f.url = $1`, [link]))
      .rows[0]?.item_id ?? null
  );
}

// ── Lecture ──────────────────────────────────────────────────────────────

export async function getFind(db: Queryable, id: string): Promise<Find | null> {
  const row = (await db.query<FindRow>(`${SELECT} WHERE i.archived_at IS NULL AND f.item_id = $1`, [id])).rows[0];
  return row ? toFind(row) : null;
}

/**
 * Trouvailles triées, filtrées. La recherche porte sur le titre et les notes
 * (plein texte en français, comme la palette), puis sur le site, les pour,
 * les contre et le rayon (mots sans accents) : « batterie », « sans chlore »,
 * « eau-claire » trouvent leur fiche.
 */
export async function listFinds(db: Queryable, filters: z.input<typeof findFilterSchema> = {}): Promise<Find[]> {
  const f = findFilterSchema.parse(filters);
  const rows = (
    await db.query<FindRow>(
      `${SELECT}
        WHERE i.archived_at IS NULL
          AND ($1::text IS NULL OR i.search_vector @@ websearch_to_tsquery('sylas_fr', $1)
               OR f_unaccent(lower(concat_ws(' ', i.title, i.summary, f.site, f.pros, f.cons, f.shelf, f.raw_text, f.preview_title)))
                  LIKE '%' || f_unaccent(lower($1)) || '%')
          AND ($2::text IS NULL OR f.kind = $2)
          AND ($3::text IS NULL OR f.theme = $3)
          AND (CASE WHEN $4::text IS NULL THEN f.status <> 'inbox' ELSE f.status = $4 END)
          AND ($5::uuid IS NULL OR f.space_id = $5
               OR f.element_id IN (SELECT element_id FROM homestead_element_spaces WHERE space_id = $5))
          AND ($6::uuid IS NULL OR f.element_id = $6)
        ORDER BY CASE f.status WHEN 'chosen' THEN 0 WHEN 'shortlisted' THEN 1 WHEN 'owned' THEN 2 WHEN 'to_review' THEN 3 ELSE 4 END,
                 i.updated_at DESC
        LIMIT $7`,
      [f.q || null, f.kind ?? null, f.theme ?? null, f.status ?? null, f.spaceId ?? null, f.elementId ?? null, f.limit],
    )
  ).rows;
  return rows.map(toFind);
}

/** La boîte « À trier », les plus anciennes d'abord. */
export async function inboxFinds(db: Queryable): Promise<Find[]> {
  return (await db.query<FindRow>(`${SELECT} WHERE i.archived_at IS NULL AND f.status = 'inbox' ORDER BY f.created_at`)).rows.map(toFind);
}

export type FindCounts = { inbox: number; total: number; byTheme: Partial<Record<FindTheme, number>> };

export async function findCounts(db: Queryable): Promise<FindCounts> {
  const rows = (
    await db.query<{ theme: FindTheme | null; status: FindStatus; n: number }>(
      `SELECT f.theme, f.status, count(*)::int AS n FROM homestead_finds f JOIN items i ON i.id = f.item_id
        WHERE i.archived_at IS NULL GROUP BY f.theme, f.status`,
    )
  ).rows;
  const counts: FindCounts = { inbox: 0, total: 0, byTheme: {} };
  for (const r of rows) {
    if (r.status === "inbox") counts.inbox += r.n;
    else {
      counts.total += r.n;
      if (r.theme) counts.byTheme[r.theme] = (counts.byTheme[r.theme] ?? 0) + r.n;
    }
  }
  return counts;
}

export async function findImage(db: Queryable, id: string): Promise<{ bytes: Buffer; type: ImageType } | null> {
  const row = (
    await db.query<{ preview_image: Buffer; preview_image_type: ImageType }>(
      `SELECT f.preview_image, f.preview_image_type FROM homestead_finds f JOIN items i ON i.id = f.item_id
        WHERE f.item_id = $1 AND i.archived_at IS NULL AND f.preview_image IS NOT NULL`,
      [id],
    )
  ).rows[0];
  return row ? { bytes: row.preview_image, type: row.preview_image_type } : null;
}

// ── Écriture ─────────────────────────────────────────────────────────────

export type CaptureVia = "app" | "share" | "voice";

/**
 * Un geste rapide : la trouvaille arrive « à trier ». Avec un lien déjà
 * connu, rend la trouvaille existante (`created: false`) : rien n'est créé
 * deux fois, et le texte ajouté complète ses notes.
 */
export async function captureFind(
  db: Queryable,
  input: z.input<typeof quickAddSchema>,
  via: CaptureVia,
  actor: Actor,
): Promise<{ id: string; created: boolean; title: string }> {
  const { input: raw } = quickAddSchema.parse(input);
  const parts = splitInput(raw);
  return withTransaction(db, async (client) => {
    const existing = await existingByUrl(client, parts.url);
    if (existing) {
      const current = (
        await client.query<{ title: string; summary: string | null }>(`SELECT title, summary FROM items WHERE id = $1`, [existing])
      ).rows[0]!;
      if (parts.text && !(current.summary ?? "").includes(parts.text)) {
        await updateItem(client, existing, { summary: [current.summary, parts.text].filter(Boolean).join("\n").slice(0, 5000) }, actor);
      }
      return { id: existing, created: false, title: current.title };
    }
    const title = provisionalTitle(parts);
    const item = await createItem(client, { kind: "homestead_find", title, summary: null, contextId: await homeContextId(client) }, actor);
    await client.query(
      `INSERT INTO homestead_finds (item_id, status, url, site, captured_via, raw_text, preview_status, proposal_status)
       VALUES ($1, 'inbox', $2, $3, $4, $5, $6, 'pending')`,
      [item.id, parts.url, siteOf(parts.url), via, raw.slice(0, 4000), parts.url ? "pending" : "skipped"],
    );
    await emitEvent(client, { type: "homestead.find_captured", actor, itemId: item.id, payload: { via, link: Boolean(parts.url) } });
    return { id: item.id, created: true, title };
  });
}

/** Une fiche complète, déjà triée (formulaire, import de Notion). */
export async function createFind(
  db: Queryable,
  input: z.input<typeof findInputSchema>,
  actor: Actor,
  options: { externalId?: string } = {},
): Promise<{ id: string; created: boolean }> {
  const data = findInputSchema.parse(input);
  return withTransaction(db, async (client) => {
    const existing = await existingByUrl(client, data.url);
    if (existing) return { id: existing, created: false };
    await checkLinks(client, data.spaceId, data.elementId);
    const item = await createItem(
      client,
      {
        kind: "homestead_find",
        title: data.title,
        summary: data.notes,
        contextId: await homeContextId(client),
        ...(options.externalId ? { source: "notion", externalId: options.externalId } : {}),
      },
      actor,
    );
    await client.query(
      `INSERT INTO homestead_finds (item_id, kind, status, theme, shelf, element_id, space_id, url, site, price_cents, pros, cons, captured_via,
                                    preview_status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)`,
      [
        item.id,
        data.kind,
        data.status,
        data.theme ?? null,
        data.shelf,
        data.elementId ?? null,
        data.spaceId ?? null,
        data.url,
        siteOf(data.url),
        cents(data.price),
        data.pros,
        data.cons,
        options.externalId ? "notion" : "app",
        // L'image d'un lien importé est cherchée plus tard par le worker, sans bloquer l'import.
        data.url ? "pending" : "skipped",
      ],
    );
    await emitEvent(client, {
      type: "homestead.find_changed",
      actor,
      itemId: item.id,
      payload: { action: "created", kind: data.kind },
    });
    return { id: item.id, created: true };
  });
}

export async function updateFind(db: Queryable, id: string, patch: z.input<typeof findPatchSchema>, actor: Actor): Promise<void> {
  const data = findPatchSchema.parse(patch);
  await withTransaction(db, async (client) => {
    const current = (await client.query<FindRow>(`${SELECT} WHERE i.archived_at IS NULL AND f.item_id = $1 FOR UPDATE OF f`, [id])).rows[0];
    if (!current) throw new AppError("NOT_FOUND", "trouvaille introuvable");
    if (current.status === "inbox" && !data.kind && !current.kind) {
      throw new AppError("INVALID_INPUT", "choisis d'abord sa sorte (équipement, idée ou lien)");
    }
    await checkLinks(client, data.spaceId, data.elementId);
    if (data.url && data.url !== current.url && (await existingByUrl(client, data.url))) {
      throw new AppError("CONFLICT", "ce lien est déjà dans une autre trouvaille");
    }
    if (data.title || data.notes !== undefined) {
      await updateItem(
        client,
        id,
        { ...(data.title ? { title: data.title } : {}), ...(data.notes !== undefined ? { summary: data.notes } : {}) },
        actor,
      );
    }
    const has = (key: keyof typeof data) => data[key] !== undefined;
    const urlChanged = has("url") && data.url !== current.url;
    await client.query(
      `UPDATE homestead_finds SET
          kind = $2, status = $3, theme = $4, shelf = $5, element_id = $6, space_id = $7, url = $8, site = $9, price_cents = $10,
          pros = $11, cons = $12,
          preview_status = CASE WHEN $13 THEN (CASE WHEN $8::text IS NULL THEN 'skipped' ELSE 'pending' END) ELSE preview_status END,
          preview_attempts = CASE WHEN $13 THEN 0 ELSE preview_attempts END,
          preview_image = CASE WHEN $13 THEN NULL ELSE preview_image END,
          preview_image_type = CASE WHEN $13 THEN NULL ELSE preview_image_type END,
          proposal_status = CASE WHEN $3 <> 'inbox' THEN 'skipped' ELSE proposal_status END
        WHERE item_id = $1`,
      [
        id,
        has("kind") ? data.kind : current.kind,
        has("status") ? data.status : current.status === "inbox" ? "to_review" : current.status,
        has("theme") ? (data.theme ?? null) : current.theme,
        has("shelf") ? data.shelf : current.shelf,
        has("elementId") ? (data.elementId ?? null) : current.element_id,
        has("spaceId") ? (data.spaceId ?? null) : current.space_id,
        has("url") ? data.url : current.url,
        has("url") ? siteOf(data.url ?? null) : current.site,
        has("price") ? cents(data.price) : current.price_cents,
        has("pros") ? data.pros : current.pros,
        has("cons") ? data.cons : current.cons,
        urlChanged,
      ],
    );
    await emitEvent(client, {
      type: "homestead.find_changed",
      actor,
      itemId: id,
      payload: { action: current.status === "inbox" ? "sorted" : "updated", kind: (data.kind ?? current.kind)! },
    });
  });
}

/**
 * Valide la proposition de Claude (ou le choix d'Alex sans proposition) :
 * la trouvaille quitte « À trier ». Chaque champ peut être corrigé au passage.
 */
export async function acceptProposal(db: Queryable, id: string, input: z.input<typeof acceptSchema>, actor: Actor): Promise<void> {
  const data = acceptSchema.parse(input);
  const find = await getFind(db, id);
  if (!find) throw new AppError("NOT_FOUND", "trouvaille introuvable");
  if (find.status !== "inbox") throw new AppError("CONFLICT", "cette trouvaille est déjà triée");
  const proposal = find.proposal;
  const kind = data.kind ?? proposal?.kind;
  if (!kind) throw new AppError("INVALID_INPUT", "choisis sa sorte : équipement, idée ou lien");
  await updateFind(
    db,
    id,
    {
      kind,
      status: data.status,
      title: data.title ?? proposal?.title ?? find.title,
      theme: data.theme !== undefined ? data.theme : (proposal?.theme ?? null),
      spaceId: data.spaceId !== undefined ? data.spaceId : (proposal?.spaceId ?? null),
      elementId: data.elementId !== undefined ? data.elementId : (proposal?.elementId ?? null),
      ...(proposal?.priceCents !== null && proposal?.priceCents !== undefined && find.priceCents === null
        ? { price: proposal.priceCents / 100 }
        : {}),
      ...(proposal?.summary && !find.notes ? { notes: proposal.summary } : {}),
    },
    actor,
  );
}

export async function removeFind(db: Queryable, id: string, actor: Actor): Promise<void> {
  await withTransaction(db, async (client) => {
    const found = await client.query<{ kind: FindKind | null }>(
      `SELECT f.kind FROM homestead_finds f JOIN items i ON i.id = f.item_id WHERE i.archived_at IS NULL AND f.item_id = $1`,
      [id],
    );
    if (!found.rowCount) throw new AppError("NOT_FOUND", "trouvaille introuvable");
    // Le lien est libéré : la même adresse pourra être partagée à nouveau.
    await client.query(`UPDATE homestead_finds SET url = NULL WHERE item_id = $1`, [id]);
    await archiveItem(client, id, actor);
    await audit(client, { actor, action: "homestead.find_removed", target: id });
  });
}

// ── Pour le worker : aperçu du lien, puis proposition de Claude ──────────

export const MAX_FIND_ATTEMPTS = 3;

export async function pendingPreviews(db: Queryable, limit = 10): Promise<{ id: string; url: string }[]> {
  return (
    await db.query<{ id: string; url: string }>(
      `SELECT f.item_id AS id, f.url FROM homestead_finds f JOIN items i ON i.id = f.item_id
        WHERE i.archived_at IS NULL AND f.preview_status = 'pending' AND f.url IS NOT NULL ORDER BY f.created_at LIMIT $1`,
      [limit],
    )
  ).rows;
}

/** Aperçu coupé (`SYLAS_LINK_PREVIEW=off`) : les liens en attente passent sans aperçu, la proposition suit. */
export async function skipPendingPreviews(db: Queryable): Promise<void> {
  await db.query(`UPDATE homestead_finds SET preview_status = 'skipped' WHERE preview_status = 'pending'`);
}

export type PreviewOutcome =
  | { status: "done"; title: string | null; description: string | null; image: { bytes: Buffer; type: ImageType } | null }
  | { status: "failed" };

/** Un échec se retente (trois fois) ; l'image est revérifiée sur ses octets avant d'être gardée. */
export async function recordPreview(db: Queryable, id: string, outcome: PreviewOutcome): Promise<void> {
  if (outcome.status === "failed") {
    await db.query(
      `UPDATE homestead_finds SET preview_attempts = preview_attempts + 1,
              preview_status = CASE WHEN preview_attempts + 1 >= $2 THEN 'failed' ELSE 'pending' END
        WHERE item_id = $1`,
      [id, MAX_FIND_ATTEMPTS],
    );
    return;
  }
  const image =
    outcome.image && sniffImage(outcome.image.bytes) === outcome.image.type && outcome.image.bytes.length <= 512_000 ? outcome.image : null;
  await db.query(
    `UPDATE homestead_finds SET preview_status = 'done', preview_attempts = preview_attempts + 1, preview_title = $2,
            preview_description = $3, preview_image = $4, preview_image_type = $5
      WHERE item_id = $1`,
    [id, outcome.title?.slice(0, 300) || null, outcome.description?.slice(0, 1000) || null, image?.bytes ?? null, image?.type ?? null],
  );
}

export type ProposalJob = {
  id: string;
  rawText: string | null;
  url: string | null;
  site: string | null;
  previewTitle: string | null;
  previewDescription: string | null;
};

/** À proposer : trouvailles à trier dont l'aperçu est fini (ou sans lien). */
export async function pendingProposals(db: Queryable, limit = 10): Promise<ProposalJob[]> {
  return (
    await db.query<ProposalJob>(
      `SELECT f.item_id AS id, f.raw_text AS "rawText", f.url, f.site, f.preview_title AS "previewTitle",
              f.preview_description AS "previewDescription"
         FROM homestead_finds f JOIN items i ON i.id = f.item_id
        WHERE i.archived_at IS NULL AND f.status = 'inbox' AND f.proposal_status = 'pending' AND f.preview_status <> 'pending'
        ORDER BY f.created_at LIMIT $1`,
      [limit],
    )
  ).rows;
}

export async function recordProposal(db: Queryable, id: string, outcome: { proposal: Proposal } | { failed: true }): Promise<void> {
  if ("failed" in outcome) {
    await db.query(
      `UPDATE homestead_finds SET proposal_attempts = proposal_attempts + 1,
              proposal_status = CASE WHEN proposal_attempts + 1 >= $2 THEN 'failed' ELSE 'pending' END
        WHERE item_id = $1 AND status = 'inbox'`,
      [id, MAX_FIND_ATTEMPTS],
    );
    return;
  }
  const proposal = proposalSchema.parse(outcome.proposal);
  await withTransaction(db, async (client) => {
    // Un espace ou un élément disparu entre-temps n'est pas proposé.
    const spaceOk = proposal.spaceId
      ? (await client.query(`SELECT 1 FROM homestead_spaces WHERE item_id = $1`, [proposal.spaceId])).rowCount
      : 0;
    const elementOk = proposal.elementId
      ? (await client.query(`SELECT 1 FROM homestead_elements WHERE item_id = $1`, [proposal.elementId])).rowCount
      : 0;
    const clean = { ...proposal, spaceId: spaceOk ? proposal.spaceId : null, elementId: elementOk ? proposal.elementId : null };
    await client.query(
      `UPDATE homestead_finds SET proposal = $2, proposal_status = 'done', proposal_attempts = proposal_attempts + 1
        WHERE item_id = $1 AND status = 'inbox'`,
      [id, JSON.stringify(clean)],
    );
  });
}

/** Ce que Claude reçoit pour ranger : les noms des espaces et des besoins (éléments), rien d'autre. */
export async function rangingContext(
  db: Queryable,
): Promise<{ spaces: { id: string; name: string }[]; elements: { id: string; name: string }[] }> {
  const spaces = (
    await db.query<{ id: string; name: string }>(
      `SELECT s.item_id AS id, i.title AS name FROM homestead_spaces s JOIN items i ON i.id = s.item_id WHERE i.archived_at IS NULL ORDER BY i.title LIMIT 150`,
    )
  ).rows;
  const elements = (
    await db.query<{ id: string; name: string }>(
      `SELECT e.item_id AS id, i.title AS name FROM homestead_elements e JOIN items i ON i.id = e.item_id WHERE i.archived_at IS NULL ORDER BY i.title LIMIT 150`,
    )
  ).rows;
  return { spaces, elements };
}
