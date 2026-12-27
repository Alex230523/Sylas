import { z } from "zod";
import { localDaySchema } from "../../lib/dates";
import { withTransaction, type Queryable } from "../../lib/db";
import type { Actor } from "../../lib/audit/audit";
import { AppError } from "../../lib/errors";
import { emitEvent } from "../../lib/events/events";
import { archiveItem, createItem, getItem, updateItem } from "../../lib/items/items";
import { linkItems, unlinkItems } from "../../lib/items/links";
import { patchOf } from "../../lib/patch";
import { localDate } from "../../lib/time";
import { createTaskLinkedTo, getTask, isClosed, setTaskStatus } from "../tasks/tasks";
import {
  ISSUE_KIND_IDS,
  ISSUE_KINDS,
  ISSUE_PAYER_IDS,
  ISSUE_STATUS_IDS,
  type IssueKind,
  type IssuePayer,
  type IssueStatus,
} from "./property-issue-format";
import type { PropertyKind } from "./property-format";

/**
 * Problèmes et travaux d'un bien (ADR 0070) : une fuite, une panne, un
 * sinistre, des travaux. Un problème est un élément `property_issue` : les
 * photos, le devis, la facture, les mails et les messages s'y relient par les
 * liens universels.
 *
 * - À la création, SYLAS pose une tâche « Fait suite à » ce problème. Régler le
 *   problème termine la tâche encore ouverte ; le retirer l'annule. Terminer la
 *   tâche depuis Tâches ne règle pas le problème : l'écran le signale.
 * - L'artisan (ou le syndic, l'assureur) est une fiche des Contacts : SYLAS
 *   tient le lien « Concerne » entre le problème et elle.
 * - Un événement dit qu'un problème a changé et le type de bien, jamais son
 *   titre, un nom ni un montant.
 */
export type Issue = {
  id: string;
  propertyId: string;
  propertyName: string;
  title: string;
  notes: string | null;
  kind: IssueKind;
  status: IssueStatus;
  openedOn: string;
  resolvedOn: string | null;
  quoteCents: number | null;
  costCents: number | null;
  payer: IssuePayer | null;
  /** Fiche des Contacts de l'artisan, quand elle existe encore. */
  contactId: string | null;
  contactName: string | null;
  contactKind: "person" | "organization" | null;
  /** La tâche liée, quand elle existe encore, et si elle est fermée. */
  taskId: string | null;
  taskClosed: boolean;
};

const text = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => v || null);
const euros = z.number().min(0).max(1_000_000_000);
const cents = (value: number | null | undefined) => (value === null || value === undefined ? null : Math.round(value * 100));
const num = (value: string | null) => (value === null ? null : Number(value));

const issueShape = z.object({
  title: z.string().trim().min(1, "titre requis").max(200),
  notes: text(5000),
  kind: z.enum(ISSUE_KIND_IDS).default("panne"),
  status: z.enum(ISSUE_STATUS_IDS).default("ouvert"),
  /** Jour où le problème est apparu ; aujourd'hui par défaut. */
  openedOn: localDaySchema.nullish(),
  /** Jour où il a été réglé ; aujourd'hui par défaut quand l'état passe à « réglé ». */
  resolvedOn: localDaySchema.nullish(),
  quote: euros.nullish(),
  cost: euros.nullish(),
  payer: z.enum(ISSUE_PAYER_IDS).nullish(),
  contactId: z.uuid().nullish(),
});
export const issueInputSchema = issueShape;
export const issuePatchSchema = patchOf(issueShape);

type IssueRow = {
  item_id: string;
  property_id: string;
  property_title: string;
  property_kind: PropertyKind;
  title: string;
  summary: string | null;
  kind: IssueKind;
  status: IssueStatus;
  opened_on: string;
  resolved_on: string | null;
  quote_cents: string | null;
  cost_cents: string | null;
  payer: IssuePayer | null;
  contact_id: string | null;
  contact_title: string | null;
  contact_kind: string | null;
  task_id: string | null;
  task_status: string | null;
};

// Un contact ou une tâche archivés ne sont plus montrés ; le problème reste.
const SELECT_ISSUE = `SELECT s.item_id, s.property_id, pi.title AS property_title, p.kind AS property_kind, i.title, i.summary, s.kind, s.status,
       s.opened_on::text, s.resolved_on::text, s.quote_cents, s.cost_cents, s.payer,
       c.id AS contact_id, c.title AS contact_title, c.kind AS contact_kind, t.item_id AS task_id, t.status AS task_status
  FROM property_issues s
  JOIN items i ON i.id = s.item_id AND i.archived_at IS NULL
  JOIN properties p ON p.item_id = s.property_id
  JOIN items pi ON pi.id = s.property_id AND pi.archived_at IS NULL
  LEFT JOIN items c ON c.id = s.contact_item_id AND c.archived_at IS NULL
  LEFT JOIN items ti ON ti.id = s.task_item_id AND ti.archived_at IS NULL
  LEFT JOIN tasks t ON t.item_id = ti.id`;

function toIssue(r: IssueRow): Issue {
  return {
    id: r.item_id,
    propertyId: r.property_id,
    propertyName: r.property_title,
    title: r.title,
    notes: r.summary,
    kind: r.kind,
    status: r.status,
    openedOn: r.opened_on,
    resolvedOn: r.resolved_on,
    quoteCents: num(r.quote_cents),
    costCents: num(r.cost_cents),
    payer: r.payer,
    contactId: r.contact_id,
    contactName: r.contact_title,
    contactKind: r.contact_kind === "person" || r.contact_kind === "organization" ? r.contact_kind : null,
    taskId: r.task_id,
    taskClosed: r.task_status !== null && isClosed(r.task_status),
  };
}

/** Les problèmes d'un bien (ou de tous) : ceux à régler d'abord, puis du plus récent au plus ancien. */
export async function listIssues(db: Queryable, propertyId?: string): Promise<Issue[]> {
  return (
    await db.query<IssueRow>(
      `${SELECT_ISSUE} WHERE ($1::uuid IS NULL OR s.property_id = $1)
        ORDER BY (s.status = 'regle'), s.opened_on DESC, i.created_at DESC LIMIT 1000`,
      [propertyId ?? null],
    )
  ).rows.map(toIssue);
}

export async function getIssue(db: Queryable, id: string): Promise<Issue | null> {
  if (!z.uuid().safeParse(id).success) return null;
  const row = (await db.query<IssueRow>(`${SELECT_ISSUE} WHERE s.item_id = $1`, [id])).rows[0];
  return row ? toIssue(row) : null;
}

async function checkContact(db: Queryable, id: string | null | undefined): Promise<string | null> {
  if (!id) return null;
  const item = await getItem(db, id);
  if (!item || item.archived_at || (item.kind !== "person" && item.kind !== "organization"))
    throw new AppError("INVALID_INPUT", "ce contact n'existe pas (ou plus) dans les Contacts");
  return id;
}

/** Pose ou retire le lien « Concerne » problème → contact. */
async function setContactLink(db: Queryable, issueId: string, from: string | null, to: string | null, actor: Actor): Promise<void> {
  if (from === to) return;
  if (from) {
    const link = (
      await db.query<{ id: string }>(`SELECT id FROM item_links WHERE from_item_id = $1 AND to_item_id = $2 AND relation = 'involves'`, [
        issueId,
        from,
      ])
    ).rows[0];
    if (link) await unlinkItems(db, link.id, actor);
  }
  if (to) await linkItems(db, { fromItemId: issueId, toItemId: to, relation: "involves" }, actor);
}

type PropertyRef = { title: string; kind: PropertyKind; context_id: string | null };

async function lockPropertyRef(db: Queryable, id: string): Promise<PropertyRef> {
  const row = (
    await db.query<PropertyRef>(
      `SELECT i.title, p.kind, i.context_id FROM properties p JOIN items i ON i.id = p.item_id
        WHERE p.item_id = $1 AND i.archived_at IS NULL FOR UPDATE OF p`,
      [id],
    )
  ).rows[0];
  if (!row) throw new AppError("NOT_FOUND", "bien introuvable");
  return row;
}

/** Ferme ou annule la tâche liée si elle est encore ouverte. */
async function closeTask(db: Queryable, taskId: string | null, status: "done" | "cancelled", actor: Actor, today: string): Promise<void> {
  if (!taskId) return;
  const task = await getTask(db, taskId, today);
  if (task && !isClosed(task.status)) await setTaskStatus(db, taskId, status, actor, today);
}

export async function createIssue(
  db: Queryable,
  propertyId: string,
  input: z.input<typeof issueInputSchema>,
  actor: Actor,
  today = localDate(),
): Promise<string> {
  const data = issueInputSchema.parse(input);
  const openedOn = data.openedOn ?? today;
  const resolved = data.status === "regle";
  const resolvedOn = resolved ? (data.resolvedOn ?? (openedOn > today ? openedOn : today)) : null;
  if (resolvedOn && resolvedOn < openedOn) throw new AppError("INVALID_INPUT", "le problème est réglé avant d'avoir commencé");
  return withTransaction(db, async (client) => {
    const property = await lockPropertyRef(client, propertyId);
    const contactId = await checkContact(client, data.contactId);
    const item = await createItem(
      client,
      { kind: "property_issue", title: data.title, summary: data.notes, contextId: property.context_id },
      actor,
    );
    // Le bien « contient » ses problèmes : la recherche et les liens du bien les montrent.
    await linkItems(client, { fromItemId: item.id, toItemId: propertyId, relation: "part_of" }, actor);
    let taskId: string | null = null;
    if (!resolved) {
      const task = await createTaskLinkedTo(
        client,
        {
          title: `${data.title} (${property.title})`.slice(0, 500),
          notes: `${ISSUE_KINDS[data.kind]} sur « ${property.title} », depuis le ${openedOn}.`,
          contextId: property.context_id,
          importance: 2,
        },
        { itemId: item.id, relation: "follows_up" },
        actor,
      );
      taskId = task.id;
    }
    await client.query(
      `INSERT INTO property_issues (item_id, property_id, kind, status, opened_on, resolved_on, quote_cents, cost_cents, payer,
                                    contact_item_id, task_item_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
      [
        item.id,
        propertyId,
        data.kind,
        data.status,
        openedOn,
        resolvedOn,
        cents(data.quote),
        cents(data.cost),
        data.payer ?? null,
        contactId,
        taskId,
      ],
    );
    await setContactLink(client, item.id, null, contactId, actor);
    await emitEvent(client, {
      type: "finance.property_changed",
      actor,
      itemId: propertyId,
      payload: { part: "issue", action: "created", kind: property.kind },
    });
    return item.id;
  });
}

type StoredIssue = {
  property_id: string;
  status: IssueStatus;
  opened_on: string;
  resolved_on: string | null;
  contact_item_id: string | null;
  task_item_id: string | null;
};

async function lockIssue(db: Queryable, id: string): Promise<StoredIssue> {
  const row = (
    await db.query<StoredIssue>(
      `SELECT s.property_id, s.status, s.opened_on::text, s.resolved_on::text, s.contact_item_id, s.task_item_id
         FROM property_issues s JOIN items i ON i.id = s.item_id AND i.archived_at IS NULL
        WHERE s.item_id = $1 FOR UPDATE OF s`,
      [id],
    )
  ).rows[0];
  if (!row) throw new AppError("NOT_FOUND", "problème introuvable");
  return row;
}

export async function updateIssue(
  db: Queryable,
  id: string,
  patch: z.input<typeof issuePatchSchema>,
  actor: Actor,
  today = localDate(),
): Promise<void> {
  const data = issuePatchSchema.parse(patch);
  await withTransaction(db, async (client) => {
    const stored = await lockIssue(client, id);
    const property = await lockPropertyRef(client, stored.property_id);
    const status = data.status ?? stored.status;
    const openedOn = data.openedOn ?? stored.opened_on;
    // Réglé : la date donnée, sinon celle déjà notée, sinon aujourd'hui. Rouvert : plus de date.
    const resolvedOn = status === "regle" ? (data.resolvedOn ?? stored.resolved_on ?? (openedOn > today ? openedOn : today)) : null;
    if (resolvedOn && resolvedOn < openedOn) throw new AppError("INVALID_INPUT", "le problème est réglé avant d'avoir commencé");
    const contactId = data.contactId !== undefined ? await checkContact(client, data.contactId) : stored.contact_item_id;
    if (data.title !== undefined || data.notes !== undefined) {
      await updateItem(
        client,
        id,
        { ...(data.title ? { title: data.title } : {}), ...(data.notes !== undefined ? { summary: data.notes } : {}) },
        actor,
      );
    }
    const set = <K extends keyof typeof data>(key: K) => data[key] !== undefined;
    await client.query(
      `UPDATE property_issues SET
          kind = coalesce($2, kind), status = $3, opened_on = $4, resolved_on = $5,
          quote_cents = CASE WHEN $6::boolean THEN $7::bigint ELSE quote_cents END,
          cost_cents = CASE WHEN $8::boolean THEN $9::bigint ELSE cost_cents END,
          payer = CASE WHEN $10::boolean THEN $11 ELSE payer END,
          contact_item_id = $12
        WHERE item_id = $1`,
      [
        id,
        data.kind ?? null,
        status,
        openedOn,
        resolvedOn,
        set("quote"),
        cents(data.quote),
        set("cost"),
        cents(data.cost),
        set("payer"),
        data.payer ?? null,
        contactId,
      ],
    );
    await setContactLink(client, id, stored.contact_item_id, contactId, actor);
    if (status === "regle" && stored.status !== "regle") await closeTask(client, stored.task_item_id, "done", actor, today);
    await emitEvent(client, {
      type: "finance.property_changed",
      actor,
      itemId: stored.property_id,
      payload: { part: "issue", action: "updated", kind: property.kind },
    });
  });
}

/** Retire un problème : l'élément est archivé, sa tâche encore ouverte est annulée ; ses documents restent dans Documents. */
export async function removeIssue(db: Queryable, id: string, actor: Actor, today = localDate()): Promise<void> {
  await withTransaction(db, async (client) => {
    const stored = await lockIssue(client, id);
    const property = await lockPropertyRef(client, stored.property_id);
    await closeTask(client, stored.task_item_id, "cancelled", actor, today);
    await archiveItem(client, id, actor);
    await emitEvent(client, {
      type: "finance.property_changed",
      actor,
      itemId: stored.property_id,
      payload: { part: "issue", action: "removed", kind: property.kind },
    });
  });
}

export type IssueDocument = { linkId: string; id: string; title: string; category: string; mimeType: string | null };

/** Photos et documents reliés au problème : ils restent dans Documents. */
export async function issueDocuments(db: Queryable, id: string): Promise<IssueDocument[]> {
  return (
    await db.query<{ link_id: string; id: string; title: string; category: string; mime_type: string | null }>(
      `SELECT l.id AS link_id, i.id, i.title, d.category, d.mime_type
         FROM item_links l JOIN items i ON i.id = l.from_item_id JOIN documents d ON d.item_id = i.id
        WHERE l.to_item_id = $1 AND l.relation = 'attached_to' AND i.archived_at IS NULL
        ORDER BY i.created_at DESC`,
      [id],
    )
  ).rows.map((r) => ({ linkId: r.link_id, id: r.id, title: r.title, category: r.category, mimeType: r.mime_type }));
}

/** Nombre de problèmes à régler par bien, pour la liste des biens. */
export async function openIssueCounts(db: Queryable): Promise<Map<string, number>> {
  const rows = (
    await db.query<{ property_id: string; n: number }>(
      `SELECT s.property_id, count(*)::int AS n FROM property_issues s JOIN items i ON i.id = s.item_id AND i.archived_at IS NULL
        WHERE s.status <> 'regle' GROUP BY s.property_id`,
    )
  ).rows;
  return new Map(rows.map((r) => [r.property_id, r.n]));
}
