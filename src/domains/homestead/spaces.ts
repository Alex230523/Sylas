import { z } from "zod";
import { withTransaction, type Queryable } from "../../lib/db";
import { audit, type Actor } from "../../lib/audit/audit";
import { AppError } from "../../lib/errors";
import { emitEvent } from "../../lib/events/events";
import { archiveItem, createItem, getItem, updateItem } from "../../lib/items/items";
import { linkItems, unlinkItems } from "../../lib/items/links";
import { addDays, localDate } from "../../lib/time";
import { spendingBetween, transactionsByIds, type TransactionRow } from "../finances/overview";
import {
  ELEMENT_STATUS_IDS,
  PRIORITY_IDS,
  SPACE_STATUS_IDS,
  ZONE_IDS,
  type ElementStatus,
  type Priority,
  type SpaceStatus,
  type Zone,
} from "./format";

/**
 * Espaces et éléments du Homestead (lot 7, ADR 0033).
 *
 * Un espace (poulailler, potager, spa…) est un élément `homestead_item`
 * (`metadata.sub = "space"`) ; un élément à prévoir (citerne, panneaux…),
 * un `homestead_item` (`metadata.sub = "element"`) rattaché à des espaces.
 * Le financement : les transactions des Finances reliées à un espace
 * (lien `part_of`), comparées à son budget et aux coûts de ses éléments.
 */
export type Space = {
  id: string;
  name: string;
  notes: string | null;
  zones: Zone[];
  status: SpaceStatus;
  priority: Priority;
  phase: number;
  budgetCents: number | null;
  elementsCostCents: number;
  spentCents: number;
  elements: number;
  plants: number;
};

export type Element = {
  id: string;
  name: string;
  notes: string | null;
  status: ElementStatus;
  costCents: number | null;
  url: string | null;
  spaceIds: string[];
};

const name = z.string().trim().min(1).max(200);
const notes = z
  .string()
  .trim()
  .max(5000)
  .nullish()
  .transform((v) => v || null);
const euros = z.number().min(0).max(100_000_000).nullish();
const cents = (value: number | null | undefined) => (value === null || value === undefined ? null : Math.round(value * 100));

export const spaceInputSchema = z.object({
  name,
  notes,
  zones: z.array(z.enum(ZONE_IDS)).max(ZONE_IDS.length).default([]),
  status: z.enum(SPACE_STATUS_IDS).default("idea"),
  priority: z.enum(PRIORITY_IDS).default("medium"),
  phase: z.number().int().min(1).max(9).default(1),
  budget: euros,
});
export const spacePatchSchema = spaceInputSchema.partial().refine((p) => Object.keys(p).length > 0, "rien à modifier");

export const elementInputSchema = z.object({
  name,
  notes,
  status: z.enum(ELEMENT_STATUS_IDS).default("idea"),
  cost: euros,
  url: z
    .url()
    .max(1000)
    .refine((u) => /^https?:\/\//.test(u), "adresse web attendue")
    .nullish(),
  spaceIds: z.array(z.uuid()).max(50).default([]),
});
export const elementPatchSchema = elementInputSchema.partial().refine((p) => Object.keys(p).length > 0, "rien à modifier");

/** Contexte « perso » s'il existe (un Homestead n'est ni Tigerstorm ni Prêt). */
export async function homeContextId(db: Queryable): Promise<string | null> {
  return (await db.query<{ id: string }>(`SELECT id FROM contexts WHERE id = 'perso' AND archived_at IS NULL`)).rows[0]?.id ?? null;
}

type SpaceRow = {
  item_id: string;
  title: string;
  summary: string | null;
  zones: Zone[];
  status: SpaceStatus;
  priority: Priority;
  phase: number;
  budget_cents: string | null;
  elements_cost: string;
  elements: string;
  plants: string;
  spent: string;
};

const SPACE_SELECT = `
  SELECT s.item_id, i.title, i.summary, s.zones, s.status, s.priority, s.phase, s.budget_cents::text,
         coalesce((SELECT sum(e.cost_cents) FROM homestead_element_spaces es JOIN homestead_elements e ON e.item_id = es.element_id
                     JOIN items ei ON ei.id = e.item_id WHERE es.space_id = s.item_id AND ei.archived_at IS NULL), 0)::text AS elements_cost,
         (SELECT count(*) FROM homestead_element_spaces es JOIN items ei ON ei.id = es.element_id
           WHERE es.space_id = s.item_id AND ei.archived_at IS NULL)::text AS elements,
         (SELECT count(*) FROM plants p JOIN items pi ON pi.id = p.item_id WHERE p.space_id = s.item_id AND pi.archived_at IS NULL)::text AS plants,
         coalesce((SELECT -sum(t.amount_cents) FROM item_links l JOIN finance_transactions t ON t.item_id = l.from_item_id
                     WHERE l.to_item_id = s.item_id AND l.relation = 'part_of'), 0)::text AS spent
    FROM homestead_spaces s JOIN items i ON i.id = s.item_id`;

function toSpace(r: SpaceRow): Space {
  return {
    id: r.item_id,
    name: r.title,
    notes: r.summary,
    zones: r.zones,
    status: r.status,
    priority: r.priority,
    phase: r.phase,
    budgetCents: r.budget_cents === null ? null : Number(r.budget_cents),
    elementsCostCents: Number(r.elements_cost),
    spentCents: Number(r.spent),
    elements: Number(r.elements),
    plants: Number(r.plants),
  };
}

export async function listSpaces(db: Queryable): Promise<Space[]> {
  const rows = (await db.query<SpaceRow>(`${SPACE_SELECT} WHERE i.archived_at IS NULL ORDER BY s.phase, i.title`)).rows;
  return rows.map(toSpace);
}

export async function getSpace(db: Queryable, id: string): Promise<Space | null> {
  if (!z.uuid().safeParse(id).success) return null;
  const row = (await db.query<SpaceRow>(`${SPACE_SELECT} WHERE i.archived_at IS NULL AND s.item_id = $1`, [id])).rows[0];
  return row ? toSpace(row) : null;
}

export async function createSpace(
  db: Queryable,
  input: z.input<typeof spaceInputSchema>,
  actor: Actor,
  externalId?: string,
): Promise<string> {
  const data = spaceInputSchema.parse(input);
  return withTransaction(db, async (client) => {
    const item = await createItem(
      client,
      {
        kind: "homestead_item",
        title: data.name,
        summary: data.notes,
        contextId: await homeContextId(client),
        source: externalId ? "notion" : "sylas",
        externalId: externalId ?? null,
        metadata: { sub: "space" },
      },
      actor,
    );
    await client.query(
      `INSERT INTO homestead_spaces (item_id, zones, status, priority, phase, budget_cents) VALUES ($1, $2, $3, $4, $5, $6)`,
      [item.id, data.zones, data.status, data.priority, data.phase, cents(data.budget)],
    );
    await emitEvent(client, {
      type: "homestead.space_changed",
      actor,
      itemId: item.id,
      payload: { action: "created", status: data.status },
    });
    return item.id;
  });
}

export async function updateSpace(db: Queryable, id: string, patch: z.input<typeof spacePatchSchema>, actor: Actor): Promise<void> {
  const data = spacePatchSchema.parse(patch);
  await withTransaction(db, async (client) => {
    const current = (await client.query<{ status: SpaceStatus }>(`SELECT status FROM homestead_spaces WHERE item_id = $1 FOR UPDATE`, [id]))
      .rows[0];
    if (!current || !(await getSpace(client, id))) throw new AppError("NOT_FOUND", "espace introuvable");
    if (data.name !== undefined || data.notes !== undefined) {
      await updateItem(
        client,
        id,
        { ...(data.name ? { title: data.name } : {}), ...(data.notes !== undefined ? { summary: data.notes } : {}) },
        actor,
        {
          emit: false,
        },
      );
    }
    await client.query(
      `UPDATE homestead_spaces SET zones = coalesce($2, zones), status = coalesce($3, status), priority = coalesce($4, priority),
              phase = coalesce($5, phase), budget_cents = CASE WHEN $6 THEN $7 ELSE budget_cents END
        WHERE item_id = $1`,
      [
        id,
        data.zones ?? null,
        data.status ?? null,
        data.priority ?? null,
        data.phase ?? null,
        data.budget !== undefined,
        cents(data.budget),
      ],
    );
    await client.query(`UPDATE items SET updated_at = now() WHERE id = $1`, [id]);
    await emitEvent(client, {
      type: "homestead.space_changed",
      actor,
      itemId: id,
      payload: { action: "updated", status: data.status ?? current.status },
    });
  });
}

export async function removeSpace(db: Queryable, id: string, actor: Actor): Promise<void> {
  await withTransaction(db, async (client) => {
    if (!(await getSpace(client, id))) throw new AppError("NOT_FOUND", "espace introuvable");
    await archiveItem(client, id, actor);
    await audit(client, { actor, action: "homestead.space_removed", target: id });
  });
}

// ── Éléments ─────────────────────────────────────────────────────────────

type ElementRow = {
  item_id: string;
  title: string;
  summary: string | null;
  status: ElementStatus;
  cost_cents: string | null;
  url: string | null;
  space_ids: string[];
};

const ELEMENT_SELECT = `
  SELECT e.item_id, i.title, i.summary, e.status, e.cost_cents::text, e.url,
         coalesce(array(SELECT es.space_id FROM homestead_element_spaces es JOIN items si ON si.id = es.space_id
                         WHERE es.element_id = e.item_id AND si.archived_at IS NULL ORDER BY si.title), '{}') AS space_ids
    FROM homestead_elements e JOIN items i ON i.id = e.item_id`;

function toElement(r: ElementRow): Element {
  return {
    id: r.item_id,
    name: r.title,
    notes: r.summary,
    status: r.status,
    costCents: r.cost_cents === null ? null : Number(r.cost_cents),
    url: r.url,
    spaceIds: r.space_ids,
  };
}

export async function listElements(db: Queryable, spaceId?: string): Promise<Element[]> {
  const rows = (
    await db.query<ElementRow>(
      `${ELEMENT_SELECT} WHERE i.archived_at IS NULL
         AND ($1::uuid IS NULL OR EXISTS (SELECT 1 FROM homestead_element_spaces es WHERE es.element_id = e.item_id AND es.space_id = $1))
       ORDER BY i.title`,
      [spaceId ?? null],
    )
  ).rows;
  return rows.map(toElement);
}

async function setElementSpaces(db: Queryable, elementId: string, spaceIds: string[]): Promise<void> {
  const unique = [...new Set(spaceIds)];
  if (unique.length) {
    const found = (
      await db.query<{ item_id: string }>(
        `SELECT s.item_id FROM homestead_spaces s JOIN items i ON i.id = s.item_id WHERE s.item_id = ANY($1::uuid[]) AND i.archived_at IS NULL`,
        [unique],
      )
    ).rows.length;
    if (found !== unique.length) throw new AppError("INVALID_INPUT", "espace inconnu");
  }
  await db.query(`DELETE FROM homestead_element_spaces WHERE element_id = $1`, [elementId]);
  for (const spaceId of unique) {
    await db.query(`INSERT INTO homestead_element_spaces (element_id, space_id) VALUES ($1, $2)`, [elementId, spaceId]);
  }
}

export async function createElement(
  db: Queryable,
  input: z.input<typeof elementInputSchema>,
  actor: Actor,
  externalId?: string,
): Promise<string> {
  const data = elementInputSchema.parse(input);
  return withTransaction(db, async (client) => {
    const item = await createItem(
      client,
      {
        kind: "homestead_item",
        title: data.name,
        summary: data.notes,
        contextId: await homeContextId(client),
        source: externalId ? "notion" : "sylas",
        externalId: externalId ?? null,
        metadata: { sub: "element" },
      },
      actor,
    );
    await client.query(`INSERT INTO homestead_elements (item_id, status, cost_cents, url) VALUES ($1, $2, $3, $4)`, [
      item.id,
      data.status,
      cents(data.cost),
      data.url ?? null,
    ]);
    await setElementSpaces(client, item.id, data.spaceIds);
    return item.id;
  });
}

export async function updateElement(db: Queryable, id: string, patch: z.input<typeof elementPatchSchema>, actor: Actor): Promise<void> {
  const data = elementPatchSchema.parse(patch);
  await withTransaction(db, async (client) => {
    const exists = (await client.query(`${ELEMENT_SELECT} WHERE i.archived_at IS NULL AND e.item_id = $1`, [id])).rowCount;
    if (!exists) throw new AppError("NOT_FOUND", "élément introuvable");
    if (data.name !== undefined || data.notes !== undefined) {
      await updateItem(
        client,
        id,
        { ...(data.name ? { title: data.name } : {}), ...(data.notes !== undefined ? { summary: data.notes } : {}) },
        actor,
      );
    }
    await client.query(
      `UPDATE homestead_elements SET status = coalesce($2, status), cost_cents = CASE WHEN $3 THEN $4 ELSE cost_cents END,
              url = CASE WHEN $5 THEN $6 ELSE url END WHERE item_id = $1`,
      [id, data.status ?? null, data.cost !== undefined, cents(data.cost), data.url !== undefined, data.url ?? null],
    );
    if (data.spaceIds) await setElementSpaces(client, id, data.spaceIds);
  });
}

export async function removeElement(db: Queryable, id: string, actor: Actor): Promise<void> {
  await withTransaction(db, async (client) => {
    const exists = (await client.query(`${ELEMENT_SELECT} WHERE i.archived_at IS NULL AND e.item_id = $1`, [id])).rowCount;
    if (!exists) throw new AppError("NOT_FOUND", "élément introuvable");
    await archiveItem(client, id, actor);
    await audit(client, { actor, action: "homestead.element_removed", target: id });
  });
}

// ── Financement ──────────────────────────────────────────────────────────

export type SpaceSpending = { linked: TransactionRow[]; spentCents: number; suggestions: TransactionRow[] };

/** Dépenses reliées à un espace, et celles des 90 derniers jours à relier. */
export async function spaceSpending(db: Queryable, spaceId: string, today = localDate()): Promise<SpaceSpending> {
  if (!(await getSpace(db, spaceId))) throw new AppError("NOT_FOUND", "espace introuvable");
  const ids = (
    await db.query<{ id: string }>(
      `SELECT l.from_item_id AS id FROM item_links l JOIN items i ON i.id = l.from_item_id
        WHERE l.to_item_id = $1 AND l.relation = 'part_of' AND i.kind = 'transaction'`,
      [spaceId],
    )
  ).rows.map((r) => r.id);
  const linked = await transactionsByIds(db, ids);
  const known = new Set(ids);
  const suggestions = (await spendingBetween(db, addDays(today, -90), today, 60)).filter((t) => !known.has(t.itemId)).slice(0, 20);
  return { linked, spentCents: linked.reduce((sum, t) => sum - t.amountCents, 0), suggestions };
}

export async function linkSpaceTransaction(db: Queryable, spaceId: string, transactionId: string, actor: Actor): Promise<void> {
  await withTransaction(db, async (client) => {
    if (!(await getSpace(client, spaceId))) throw new AppError("NOT_FOUND", "espace introuvable");
    const tx = await getItem(client, transactionId);
    if (!tx || tx.kind !== "transaction") throw new AppError("NOT_FOUND", "transaction introuvable");
    await linkItems(client, { fromItemId: transactionId, toItemId: spaceId, relation: "part_of" }, actor);
  });
}

export async function unlinkSpaceTransaction(db: Queryable, spaceId: string, transactionId: string, actor: Actor): Promise<void> {
  await withTransaction(db, async (client) => {
    const link = (
      await client.query<{ id: string }>(`SELECT id FROM item_links WHERE from_item_id = $1 AND to_item_id = $2 AND relation = 'part_of'`, [
        transactionId,
        spaceId,
      ])
    ).rows[0];
    if (!link) throw new AppError("NOT_FOUND", "cette dépense n'est pas reliée à l'espace");
    await unlinkItems(client, link.id, actor);
  });
}

/** Tableau zones × état : nombre d'espaces et budget, pour la vue d'ensemble. */
export function overview(spaces: Space[]): {
  byZone: { zone: Zone; spaces: number; budgetCents: number; spentCents: number; done: number }[];
  totals: { budgetCents: number; elementsCostCents: number; spentCents: number; spaces: number; done: number };
} {
  const byZone = ZONE_IDS.map((zone) => {
    const list = spaces.filter((s) => s.zones.includes(zone));
    return {
      zone,
      spaces: list.length,
      budgetCents: list.reduce((s, x) => s + (x.budgetCents ?? 0), 0),
      spentCents: list.reduce((s, x) => s + x.spentCents, 0),
      done: list.filter((x) => x.status === "done").length,
    };
  }).filter((z) => z.spaces > 0);
  return {
    byZone,
    totals: {
      budgetCents: spaces.reduce((s, x) => s + (x.budgetCents ?? 0), 0),
      elementsCostCents: spaces.reduce((s, x) => s + x.elementsCostCents, 0),
      spentCents: spaces.reduce((s, x) => s + x.spentCents, 0),
      spaces: spaces.length,
      done: spaces.filter((x) => x.status === "done").length,
    },
  };
}
