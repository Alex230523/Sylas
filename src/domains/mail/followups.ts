import { z } from "zod";
import { withTransaction, type PoolClient, type Queryable } from "../../lib/db";
import { AppError } from "../../lib/errors";
import type { Actor } from "../../lib/audit/audit";
import { emitEvent } from "../../lib/events/events";
import { linkItems } from "../../lib/items/links";
import { addDays, localDate } from "../../lib/time";
import { createTask, setTaskStatus, updateTask } from "../tasks/tasks";
import { DOC_VERSION, renderText, type ComposeDoc } from "./compose-doc";
import { startComposition } from "./compositions";
import { classifyIncoming, DEFAULT_FOLLOWUP_DAYS, nudgeParagraphs, type IncomingKind } from "./followup-rules";
import { senderLabel, type MailAddress } from "./message";

/**
 * Suivis « en attente de réponse » (Communication V7, étape 10A, 12.1). Un suivi = un fil dont Alex attend une
 * réponse, adossé à UNE tâche « en attente » qui porte l'échéance : modifier l'une ou l'autre revient au même, et
 * terminer la tâche clôt le suivi. Rien ne part jamais seul : une relance est un brouillon.
 */

const id = z.uuid();
const days = z.number().int().min(1).max(90);
const THREAD = `coalesce(m.thread_id, m.provider_id)`;
/** Un suivi n'est ouvert que si sa tâche l'est encore : la terminer ailleurs dans SYLAS suffit. */
const OPEN = `f.status <> 'closed' AND t.status NOT IN ('done', 'cancelled') AND ti.archived_at IS NULL`;

export type RecipientState = "waiting" | "auto" | "failed" | "replied";
export type FollowupState = "waiting" | "due" | "ready" | "partial" | "failed" | "closed";
export type Followup = {
  id: string;
  mailId: string;
  taskId: string;
  connectorId: string;
  accountLabel: string;
  subject: string;
  project: { id: string; label: string; color: string | null } | null;
  sentAt: Date;
  dueOn: string | null;
  delayDays: number;
  customDelay: boolean;
  state: FollowupState;
  outcome: "reply" | "elsewhere" | "manual" | null;
  remaining: string | null;
  nudges: number;
  /** Une relance (brouillon) attend d'être relue. */
  draftId: string | null;
  closedAt: Date | null;
  recipients: { address: string; name: string | null; state: RecipientState; at: Date | null }[];
};

type Row = {
  id: string;
  mail_item_id: string;
  task_item_id: string;
  connector_id: string;
  account_label: string;
  subject: string;
  context_id: string | null;
  context_label: string | null;
  context_color: string | null;
  sent_at: Date;
  due_on: string | null;
  delay_days: number;
  custom_delay: boolean;
  status: "waiting" | "partial" | "closed";
  open: boolean;
  outcome: Followup["outcome"];
  remaining: string | null;
  nudges: number;
  draft_id: string | null;
  closed_at: Date | null;
  recipients: { address: string; name: string | null; state: RecipientState; at: string | null }[];
};

const SELECT = `SELECT f.id, f.mail_item_id, f.task_item_id, f.connector_id, c.label AS account_label, m.subject,
         ti.context_id, x.label AS context_label, x.color AS context_color, f.sent_at, t.due_on::text, f.delay_days, f.custom_delay,
         f.status, (${OPEN}) AS open, f.outcome, f.remaining, f.nudges, d.id AS draft_id, coalesce(f.closed_at, t.completed_at) AS closed_at,
         coalesce((SELECT jsonb_agg(jsonb_build_object('address', r.address, 'name', r.name, 'state', r.state, 'at', r.state_at)
                                    ORDER BY r.address) FROM mail_followup_recipients r WHERE r.followup_id = f.id), '[]') AS recipients
    FROM mail_followups f
    JOIN mail_messages m ON m.item_id = f.mail_item_id
    JOIN connectors c ON c.id = f.connector_id
    JOIN tasks t ON t.item_id = f.task_item_id
    JOIN items ti ON ti.id = f.task_item_id
    LEFT JOIN contexts x ON x.id = ti.context_id
    LEFT JOIN LATERAL (SELECT md.id FROM mail_drafts md JOIN mail_messages dm ON dm.item_id = md.mail_item_id
                        WHERE dm.connector_id = f.connector_id AND coalesce(dm.thread_id, dm.provider_id) = f.thread_key
                          AND md.status IN ('draft', 'failed') AND length(btrim(md.body)) > 0
                        ORDER BY md.updated_at DESC LIMIT 1) d ON true`;

function toFollowup(row: Row, today: string): Followup {
  const recipients = row.recipients.map((r) => ({ ...r, at: r.at ? new Date(r.at) : null }));
  const pending = recipients.filter((r) => r.state !== "replied");
  const state: FollowupState = !row.open
    ? "closed"
    : pending.length > 0 && pending.every((r) => r.state === "failed")
      ? "failed"
      : row.draft_id
        ? "ready"
        : row.due_on && row.due_on <= today
          ? "due"
          : row.status === "partial"
            ? "partial"
            : "waiting";
  return {
    id: row.id,
    mailId: row.mail_item_id,
    taskId: row.task_item_id,
    connectorId: row.connector_id,
    accountLabel: row.account_label,
    subject: row.subject,
    project: row.context_id ? { id: row.context_id, label: row.context_label ?? row.context_id, color: row.context_color } : null,
    sentAt: row.sent_at,
    dueOn: row.due_on,
    delayDays: row.delay_days,
    customDelay: row.custom_delay,
    state,
    outcome: row.outcome ?? (row.open ? null : "manual"),
    remaining: row.remaining,
    nudges: row.nudges,
    draftId: row.draft_id,
    closedAt: row.open ? null : row.closed_at,
    recipients,
  };
}

/** Les suivis ouverts (relance la plus proche d'abord), ou ceux clos depuis `closedWithinDays` jours. */
export async function listFollowups(
  db: Queryable,
  options: { connectorId?: string; projectId?: string; closedWithinDays?: number; limit?: number; today?: string } = {},
): Promise<Followup[]> {
  const closed = options.closedWithinDays !== undefined;
  const rows = (
    await db.query<Row>(
      `${SELECT}
       WHERE ${closed ? `NOT (${OPEN}) AND coalesce(f.closed_at, t.completed_at, ti.archived_at) > now() - make_interval(days => $3)` : `${OPEN} AND $3::int IS NULL`}
         AND ($1::text IS NULL OR f.connector_id = $1) AND ($2::text IS NULL OR ti.context_id = $2)
       ORDER BY ${closed ? "closed_at DESC NULLS LAST" : "t.due_on NULLS LAST"}, f.sent_at, f.id LIMIT $4`,
      [options.connectorId ?? null, options.projectId ?? null, options.closedWithinDays ?? null, options.limit ?? 100],
    )
  ).rows;
  const today = options.today ?? localDate();
  return rows.map((r) => toFollowup(r, today));
}

export async function countFollowups(db: Queryable, connectorId?: string): Promise<number> {
  return (
    await db.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM mail_followups f JOIN tasks t ON t.item_id = f.task_item_id JOIN items ti ON ti.id = f.task_item_id
        WHERE ${OPEN} AND ($1::text IS NULL OR f.connector_id = $1)`,
      [connectorId ?? null],
    )
  ).rows[0]!.n;
}

export async function getFollowup(db: Queryable, followupId: string, today = localDate()): Promise<Followup | null> {
  const row = (await db.query<Row>(`${SELECT} WHERE f.id = $1`, [followupId])).rows[0];
  return row ? toFollowup(row, today) : null;
}

/** Le suivi ouvert du fil de ce mail, s'il y en a un. */
export async function followupOfMail(db: Queryable, mailId: string, today = localDate()): Promise<Followup | null> {
  const row = (
    await db.query<Row>(
      `${SELECT} WHERE ${OPEN} AND (f.connector_id, f.thread_key) = (SELECT o.connector_id, coalesce(o.thread_id, o.provider_id)
                                                                      FROM mail_messages o WHERE o.item_id = $1)`,
      [mailId],
    )
  ).rows[0];
  return row ? toFollowup(row, today) : null;
}

// ── Délais ──────────────────────────────────────────────────────────────

/** Le délai de relance de chaque projet réglé ; les autres prennent le délai habituel. */
export async function followupDelays(db: Queryable): Promise<Record<string, number>> {
  const rows = (await db.query<{ context_id: string; days: number }>("SELECT context_id, days FROM mail_followup_delays")).rows;
  return Object.fromEntries(rows.map((r) => [r.context_id, r.days]));
}

async function delayFor(db: Queryable, contextId: string | null): Promise<number> {
  if (!contextId) return DEFAULT_FOLLOWUP_DAYS;
  const row = (await db.query<{ days: number }>("SELECT days FROM mail_followup_delays WHERE context_id = $1", [contextId])).rows[0];
  return row?.days ?? DEFAULT_FOLLOWUP_DAYS;
}

export const followupDelayInput = z.strictObject({ contextId: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/), days: days.nullable() });

/**
 * Régler le délai d'un projet (null : le délai habituel). Il vaut pour les prochains envois : l'échéance d'un suivi
 * déjà ouvert ne bouge pas sans qu'Alex y touche.
 */
export async function setFollowupDelay(db: Queryable, input: z.input<typeof followupDelayInput>, actor: Actor): Promise<void> {
  const data = followupDelayInput.parse(input);
  await withTransaction(db, async (client) => {
    if (!(await client.query("SELECT 1 FROM contexts WHERE id = $1 AND archived_at IS NULL", [data.contextId])).rowCount)
      throw new AppError("NOT_FOUND", "Ce projet n'existe plus.");
    if (data.days === null) await client.query("DELETE FROM mail_followup_delays WHERE context_id = $1", [data.contextId]);
    else
      await client.query(
        `INSERT INTO mail_followup_delays (context_id, days) VALUES ($1, $2)
         ON CONFLICT (context_id) DO UPDATE SET days = $2, updated_at = now()`,
        [data.contextId, data.days],
      );
    await emitEvent(client, { type: "mail.followup_changed", actor, payload: { change: "delay" } });
  });
}

// ── Ouvrir un suivi ─────────────────────────────────────────────────────

type Anchor = {
  item_id: string;
  connector_id: string;
  thread_key: string;
  subject: string;
  folder: string;
  context_id: string | null;
  from_address: string | null;
  from_name: string | null;
  to_addresses: MailAddress[];
  sent_at: Date;
  own: string;
};

async function anchorOf(db: Queryable, mailId: string): Promise<Anchor | null> {
  return (
    (
      await db.query<Anchor>(
        `SELECT m.item_id, m.connector_id, ${THREAD} AS thread_key, m.subject, m.folder, i.context_id, m.from_address, m.from_name,
                m.to_addresses, coalesce(m.sent_at, m.received_at) AS sent_at, lower(coalesce(c.config->>'address', '')) AS own
           FROM mail_messages m JOIN items i ON i.id = m.item_id AND i.archived_at IS NULL JOIN connectors c ON c.id = m.connector_id
          WHERE m.item_id = $1`,
        [mailId],
      )
    ).rows[0] ?? null
  );
}

const nameOf = (r: { name: string | null; address: string }) => senderLabel({ name: r.name, address: r.address });
const waitingFor = (people: { name: string | null; address: string }[]) => people.map(nameOf).join(", ").slice(0, 200).trim() || null;

function cleanRecipients(list: MailAddress[], own: string): { address: string; name: string | null }[] {
  const seen = new Map<string, { address: string; name: string | null }>();
  for (const a of list) {
    const address = a.address.trim().toLowerCase();
    if (address.length < 3 || address === own || seen.has(address)) continue;
    seen.set(address, { address, name: a.name?.trim().slice(0, 200) || null });
  }
  return [...seen.values()];
}

/** Verrouille le suivi ouvert du fil ; celui dont la tâche a été terminée ailleurs est clos au passage. */
async function openOnThread(client: PoolClient, connectorId: string, threadKey: string) {
  const row = (
    await client.query<{ id: string; task_item_id: string; delay_days: number; still: boolean }>(
      `SELECT f.id, f.task_item_id, f.delay_days, (${OPEN}) AS still
         FROM mail_followups f JOIN tasks t ON t.item_id = f.task_item_id JOIN items ti ON ti.id = f.task_item_id
        WHERE f.connector_id = $1 AND f.thread_key = $2 AND f.status <> 'closed' FOR UPDATE OF f`,
      [connectorId, threadKey],
    )
  ).rows[0];
  if (!row) return null;
  if (row.still) return row;
  await client.query("UPDATE mail_followups SET status = 'closed', outcome = 'manual', closed_at = now() WHERE id = $1", [row.id]);
  return null;
}

async function open(
  client: PoolClient,
  anchor: Anchor,
  input: { to: MailAddress[]; sentAt: Date; days?: number; nudge?: boolean },
  actor: Actor,
  today: string,
): Promise<{ id: string; taskId: string; created: boolean }> {
  // Deux clics, ou le clic et la règle, se rangent l'un derrière l'autre : jamais deux suivis ni deux tâches.
  await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [`followup:${anchor.connector_id}:${anchor.thread_key}`]);
  const recipients = cleanRecipients(input.to, anchor.own);
  const existing = await openOnThread(client, anchor.connector_id, anchor.thread_key);
  if (existing) {
    // Un nouvel envoi dans un fil déjà suivi : le compte repart de cet envoi, pour les mêmes personnes et les nouvelles.
    const dueOn = addDays(today, existing.delay_days);
    await client.query("UPDATE mail_followups SET sent_at = $2, nudges = nudges + $3 WHERE id = $1", [
      existing.id,
      input.sentAt,
      input.nudge ? 1 : 0,
    ]);
    for (const r of recipients)
      await client.query(
        `INSERT INTO mail_followup_recipients (followup_id, address, name) VALUES ($1, $2, $3)
         ON CONFLICT (followup_id, address) DO UPDATE SET state = 'waiting', state_at = NULL`,
        [existing.id, r.address, r.name],
      );
    await updateTask(client, existing.task_item_id, { dueOn }, actor, today);
    await refreshWaitingFor(client, existing.id, existing.task_item_id, actor, today);
    await emitEvent(client, { type: "mail.followup_changed", actor, itemId: anchor.item_id, payload: { change: "sent_again" } });
    return { id: existing.id, taskId: existing.task_item_id, created: false };
  }
  const delay = input.days ?? (await delayFor(client, anchor.context_id));
  const task = await createTask(
    client,
    {
      title: `Réponse attendue : ${anchor.subject.trim() || "(sans objet)"}`.slice(0, 300),
      status: "waiting",
      waitingFor: waitingFor(recipients),
      dueOn: addDays(today, delay),
      contextId: anchor.context_id,
      importance: 2,
    },
    actor,
  );
  await linkItems(client, { fromItemId: task.id, toItemId: anchor.item_id, relation: "created_from" }, actor);
  const created = (
    await client.query<{ id: string }>(
      `INSERT INTO mail_followups (connector_id, thread_key, mail_item_id, task_item_id, sent_at, delay_days, custom_delay)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
      [anchor.connector_id, anchor.thread_key, anchor.item_id, task.id, input.sentAt, delay, input.days !== undefined],
    )
  ).rows[0]!;
  for (const r of recipients)
    await client.query("INSERT INTO mail_followup_recipients (followup_id, address, name) VALUES ($1, $2, $3)", [
      created.id,
      r.address,
      r.name,
    ]);
  await emitEvent(client, { type: "mail.followup_changed", actor, itemId: anchor.item_id, payload: { change: "started" } });
  return { id: created.id, taskId: task.id, created: true };
}

/** La tâche dit qui on attend encore. */
async function refreshWaitingFor(client: PoolClient, followupId: string, taskId: string, actor: Actor, today: string) {
  const pending = (
    await client.query<{ address: string; name: string | null }>(
      "SELECT address, name FROM mail_followup_recipients WHERE followup_id = $1 AND state <> 'replied' ORDER BY address",
      [followupId],
    )
  ).rows;
  const label = waitingFor(pending);
  if (label) await updateTask(client, taskId, { waitingFor: label }, actor, today);
}

export const followupStartInput = z.strictObject({ mailItemId: id, days: days.optional() });

/** « Suivre la réponse » depuis un fil déjà envoyé : le suivi part du dernier envoi d'Alex. */
export async function startFollowup(db: Queryable, input: z.input<typeof followupStartInput>, actor: Actor, today = localDate()) {
  const data = followupStartInput.parse(input);
  return withTransaction(db, async (client) => {
    const opened = await anchorOf(client, data.mailItemId);
    if (!opened) throw new AppError("NOT_FOUND", "Ce mail n'existe plus.");
    const last = (
      await client.query<{ item_id: string; folder: string }>(
        `SELECT m.item_id, m.folder FROM mail_messages m JOIN items i ON i.id = m.item_id AND i.archived_at IS NULL
          WHERE m.connector_id = $1 AND ${THREAD} = $2 AND m.folder NOT IN ('drafts', 'trash', 'spam')
          ORDER BY m.received_at DESC, m.item_id LIMIT 1`,
        [opened.connector_id, opened.thread_key],
      )
    ).rows[0];
    if (last?.folder !== "sent")
      throw new AppError("CONFLICT", "Le dernier message de ce fil n'est pas de toi : il n'y a pas de réponse à attendre.");
    const anchor = (await anchorOf(client, last.item_id))!;
    return open(client, anchor, { to: anchor.to_addresses, sentAt: anchor.sent_at, days: data.days }, actor, today);
  });
}

/**
 * Un mail est parti de SYLAS (événement `mail.sent`). Une réponse suivie ouvre son suivi ; tout envoi dans un fil déjà
 * suivi fait repartir le compte. Un nouveau mail n'a pas encore de fil : voir `followSentCopy`.
 */
export async function followSentReply(client: PoolClient, mailItemId: string, followUp: boolean, actor: Actor, today: string) {
  const anchor = await anchorOf(client, mailItemId);
  if (!anchor) return null;
  if (!followUp && !(await openOnThread(client, anchor.connector_id, anchor.thread_key))) return null;
  const draft = (
    await client.query<{ to_addresses: MailAddress[]; sent_at: Date }>(
      `SELECT to_addresses, sent_at FROM mail_drafts WHERE mail_item_id = $1 AND status = 'sent' ORDER BY sent_at DESC LIMIT 1`,
      [mailItemId],
    )
  ).rows[0];
  const to = draft?.to_addresses.length
    ? draft.to_addresses.map((a) => ({ ...a, name: a.name ?? (sameAddress(a.address, anchor.from_address) ? anchor.from_name : null) }))
    : anchor.from_address
      ? [{ name: anchor.from_name, address: anchor.from_address }]
      : [];
  return open(client, anchor, { to, sentAt: draft?.sent_at ?? new Date(), nudge: followUp }, actor, today);
}

const sameAddress = (a: string, b: string | null) => a.trim().toLowerCase() === (b ?? "").trim().toLowerCase();

/**
 * La copie envoyée d'un NOUVEAU mail suivi revient du fournisseur : elle a enfin un fil, le suivi peut s'ouvrir.
 * Elle se reconnaît à son identifiant ; à défaut (Outlook le réécrit), à l'objet, au destinataire et à l'heure.
 */
export async function followSentCopy(client: PoolClient, mailItemId: string, actor: Actor, today: string) {
  const draft = (
    await client.query<{ id: string }>(
      `SELECT d.id FROM mail_drafts d JOIN mail_messages m ON m.item_id = $1 AND m.folder = 'sent' AND d.connector_id = m.connector_id
        WHERE d.kind = 'new' AND d.follow_up AND d.status = 'sent'
          AND (d.message_id_header = m.message_id_header OR d.provider_message_id = m.provider_id
               OR (d.subject = m.subject AND abs(extract(epoch FROM d.sent_at - coalesce(m.sent_at, m.received_at))) < 900
                   AND lower(d.to_addresses->0->>'address') = lower(m.to_addresses->0->>'address')))
        ORDER BY (d.message_id_header = m.message_id_header) DESC NULLS LAST, d.sent_at DESC LIMIT 1 FOR UPDATE OF d`,
      [mailItemId],
    )
  ).rows[0];
  if (!draft) return null;
  const anchor = await anchorOf(client, mailItemId);
  if (!anchor) return null;
  // La demande est prise en compte une fois : une seconde copie du même envoi ne rouvre rien.
  await client.query("UPDATE mail_drafts SET follow_up = false WHERE id = $1", [draft.id]);
  return open(client, anchor, { to: anchor.to_addresses, sentAt: anchor.sent_at }, actor, today);
}

// ── Ce qui arrive ───────────────────────────────────────────────────────

export type IncomingOutcome = {
  followupId: string;
  taskId: string;
  mailId: string;
  kind: IncomingKind;
  closed: boolean;
  remaining: number;
};

/**
 * Un mail arrive : que change-t-il à un suivi ? Une vraie réponse du fil marque son auteur, et clôt le suivi quand
 * plus personne ne manque. Une absence, un accusé automatique et un échec de livraison se voient, sans rien clore.
 */
export async function recordIncoming(client: PoolClient, mailItemId: string, actor: Actor, today: string): Promise<IncomingOutcome | null> {
  const mail = (
    await client.query<{
      connector_id: string;
      thread_key: string;
      from_address: string | null;
      subject: string;
      is_bulk: boolean;
      received_at: Date;
      body: string;
      own: string;
    }>(
      `SELECT m.connector_id, ${THREAD} AS thread_key, m.from_address, m.subject, m.is_bulk, m.received_at,
              lower(coalesce(m.body_text, m.snippet)) AS body, lower(coalesce(c.config->>'address', '')) AS own
         FROM mail_messages m JOIN connectors c ON c.id = m.connector_id WHERE m.item_id = $1`,
      [mailItemId],
    )
  ).rows[0];
  if (!mail || sameAddress(mail.from_address ?? "", mail.own)) return null;
  const kind = classifyIncoming({ from: mail.from_address, subject: mail.subject, isBulk: mail.is_bulk });
  const found = (
    await client.query<{ id: string; task_item_id: string; mail_item_id: string }>(
      `SELECT f.id, f.task_item_id, f.mail_item_id
         FROM mail_followups f JOIN tasks t ON t.item_id = f.task_item_id JOIN items ti ON ti.id = f.task_item_id
        WHERE f.connector_id = $1 AND ${OPEN} AND f.sent_at < $3
          AND (f.thread_key = $2
               -- Un avis d'échec arrive souvent hors du fil : il nomme l'adresse, peu après l'envoi.
               OR ($4 AND f.sent_at > $3::timestamptz - interval '5 days'
                   AND EXISTS (SELECT 1 FROM mail_followup_recipients r WHERE r.followup_id = f.id AND position(r.address IN $5) > 0)))
        ORDER BY (f.thread_key = $2) DESC, f.sent_at DESC LIMIT 1 FOR UPDATE OF f`,
      [mail.connector_id, mail.thread_key, mail.received_at, kind === "failed", mail.body],
    )
  ).rows[0];
  if (!found) return null;
  const recipients = (
    await client.query<{ address: string; state: RecipientState }>(
      "SELECT address, state FROM mail_followup_recipients WHERE followup_id = $1",
      [found.id],
    )
  ).rows;
  const from = (mail.from_address ?? "").toLowerCase();
  const touched =
    kind === "failed"
      ? recipients.filter((r) => mail.body.includes(r.address)).map((r) => r.address)
      : recipients.filter((r) => r.address === from).map((r) => r.address);
  // Un seul destinataire : la réponse du fil est la sienne, même écrite depuis une autre adresse.
  if (!touched.length && recipients.length === 1) touched.push(recipients[0]!.address);
  if (touched.length)
    await client.query(
      `UPDATE mail_followup_recipients SET state = $3, state_at = $4
        WHERE followup_id = $1 AND address = ANY($2) AND state <> 'replied'`,
      [found.id, touched, kind === "reply" ? "replied" : kind, mail.received_at],
    );
  const outcome = { followupId: found.id, taskId: found.task_item_id, mailId: found.mail_item_id, kind };
  if (kind !== "reply") {
    await emitEvent(client, { type: "mail.followup_changed", actor, itemId: found.mail_item_id, payload: { change: kind } });
    return { ...outcome, closed: false, remaining: recipients.filter((r) => r.state !== "replied").length };
  }
  const remaining = recipients.filter((r) => r.state !== "replied" && !touched.includes(r.address)).length;
  if (remaining === 0) await close(client, found.id, found.task_item_id, "reply", actor, today);
  else {
    await client.query("UPDATE mail_followups SET status = 'partial' WHERE id = $1", [found.id]);
    await refreshWaitingFor(client, found.id, found.task_item_id, actor, today);
    await emitEvent(client, { type: "mail.followup_changed", actor, itemId: found.mail_item_id, payload: { change: "partial" } });
  }
  return { ...outcome, closed: remaining === 0, remaining };
}

// ── Gestes d'Alex ───────────────────────────────────────────────────────

async function close(
  client: PoolClient,
  followupId: string,
  taskId: string,
  outcome: "reply" | "elsewhere" | "manual",
  actor: Actor,
  today: string,
) {
  await client.query("UPDATE mail_followups SET status = 'closed', outcome = $2, closed_at = now() WHERE id = $1", [followupId, outcome]);
  await setTaskStatus(client, taskId, "done", actor, today);
  await emitEvent(client, { type: "mail.followup_changed", actor, payload: { change: "closed" } });
}

type Locked = {
  id: string;
  task_item_id: string;
  mail_item_id: string;
  status: string;
  still: boolean;
  connector_id: string;
  thread_key: string;
};

/** Verrouille un suivi et relit son état : entre l'affichage et le clic, la réponse a pu arriver par mail. */
export async function lockFollowup(client: PoolClient, followupId: string): Promise<Locked> {
  const row = (
    await client.query<Locked>(
      `SELECT f.id, f.task_item_id, f.mail_item_id, f.status, f.connector_id, f.thread_key, (${OPEN}) AS still
         FROM mail_followups f JOIN tasks t ON t.item_id = f.task_item_id JOIN items ti ON ti.id = f.task_item_id
        WHERE f.id = $1 FOR UPDATE OF f`,
      [followupId],
    )
  ).rows[0];
  if (!row) throw new AppError("NOT_FOUND", "Ce suivi n'existe plus.");
  return row;
}

const ALREADY = "Ce suivi est déjà clos : une réponse est arrivée ou tu l'as terminé. Rien n'a été changé.";

export async function closeFollowup(db: Queryable, input: { id: string }, actor: Actor, today = localDate()): Promise<Followup> {
  return withTransaction(db, async (client) => {
    const row = await lockFollowup(client, input.id);
    if (!row.still) throw new AppError("CONFLICT", ALREADY);
    await close(client, row.id, row.task_item_id, "manual", actor, today);
    return (await getFollowup(client, row.id, today))!;
  });
}

/** Rouvrir un suivi clos (par erreur, ou par une réponse qui n'en était pas une) : la relance repart d'aujourd'hui. */
export async function reopenFollowup(db: Queryable, input: { id: string }, actor: Actor, today = localDate()): Promise<Followup> {
  return withTransaction(db, async (client) => {
    const row = await lockFollowup(client, input.id);
    if (row.still) return (await getFollowup(client, row.id, today))!;
    const other = await openOnThread(client, row.connector_id, row.thread_key);
    if (other && other.id !== row.id) throw new AppError("CONFLICT", "Ce fil a déjà un autre suivi ouvert.");
    const f = (
      await client.query<{ delay_days: number }>(
        `UPDATE mail_followups SET status = 'waiting', outcome = NULL, closed_at = NULL WHERE id = $1 RETURNING delay_days`,
        [row.id],
      )
    ).rows[0]!;
    // Tous avaient répondu : on ne peut plus savoir qui manque, le suivi les attend de nouveau tous.
    await client.query(
      `UPDATE mail_followup_recipients SET state = 'waiting', state_at = NULL
        WHERE followup_id = $1 AND NOT EXISTS (SELECT 1 FROM mail_followup_recipients o WHERE o.followup_id = $1 AND o.state <> 'replied')`,
      [row.id],
    );
    await updateTask(client, row.task_item_id, { status: "waiting", dueOn: addDays(today, f.delay_days) }, actor, today);
    await refreshWaitingFor(client, row.id, row.task_item_id, actor, today);
    await emitEvent(client, { type: "mail.followup_changed", actor, itemId: row.mail_item_id, payload: { change: "reopened" } });
    return (await getFollowup(client, row.id, today))!;
  });
}

export const followupUpdateInput = z
  .strictObject({ id, days: days.optional(), remaining: z.string().trim().max(500).nullable().optional() })
  .refine((v) => v.days !== undefined || v.remaining !== undefined, "rien à modifier");

/** Le délai de CE fil (compté depuis l'envoi, jamais avant demain), et ce qui manque encore. */
export async function updateFollowup(db: Queryable, input: z.input<typeof followupUpdateInput>, actor: Actor, today = localDate()) {
  const data = followupUpdateInput.parse(input);
  return withTransaction(db, async (client) => {
    const row = await lockFollowup(client, data.id);
    if (!row.still) throw new AppError("CONFLICT", ALREADY);
    if (data.days !== undefined) {
      const f = (
        await client.query<{ sent_at: Date }>(
          "UPDATE mail_followups SET delay_days = $2, custom_delay = true WHERE id = $1 RETURNING sent_at",
          [row.id, data.days],
        )
      ).rows[0]!;
      const fromSent = addDays(localDate(f.sent_at), data.days);
      const tomorrow = addDays(today, 1);
      await updateTask(client, row.task_item_id, { dueOn: fromSent > tomorrow ? fromSent : tomorrow }, actor, today);
    }
    if (data.remaining !== undefined)
      await client.query("UPDATE mail_followups SET remaining = $2 WHERE id = $1", [row.id, data.remaining || null]);
    await emitEvent(client, { type: "mail.followup_changed", actor, itemId: row.mail_item_id, payload: { change: "updated" } });
    return (await getFollowup(client, row.id, today))!;
  });
}

/**
 * Préparer la relance : un brouillon dans le fil, adressé à ceux qui manquent, avec ce qui manque encore. Un brouillon
 * déjà écrit est rouvert tel quel. Rien ne part : Alex relit, corrige et envoie.
 */
export async function prepareNudge(db: Queryable, input: { id: string }, actor: Actor, today = localDate()): Promise<{ draftId: string }> {
  return withTransaction(db, async (client) => {
    const row = await lockFollowup(client, input.id);
    if (!row.still) throw new AppError("CONFLICT", ALREADY);
    const f = (await getFollowup(client, row.id, today))!;
    if (f.draftId) return { draftId: f.draftId };
    const draft = await startComposition(client, { mailItemId: row.mail_item_id, mode: "reply" }, actor);
    const elapsed = Math.max(0, Math.round((Date.parse(today) - Date.parse(localDate(f.sentAt))) / 86_400_000));
    const document: ComposeDoc = {
      v: DOC_VERSION,
      blocks: nudgeParagraphs({ subject: f.subject, days: elapsed, remaining: f.remaining }).map((text, i) => ({
        id: `p-${i + 1}`,
        type: "paragraph" as const,
        runs: [{ text }],
      })),
    };
    const missing = f.recipients.filter((r) => r.state !== "replied").map(({ name, address }) => ({ name, address }));
    await client.query(
      `UPDATE mail_drafts SET document = $2, body = $3, follow_up = true, revision = revision + 1,
              to_addresses = CASE WHEN jsonb_array_length($4::jsonb) > 0 THEN $4::jsonb ELSE to_addresses END
        WHERE id = $1`,
      [draft.id, JSON.stringify(document), renderText(document), JSON.stringify(missing)],
    );
    await emitEvent(client, { type: "mail.followup_changed", actor, itemId: row.mail_item_id, payload: { change: "nudge_prepared" } });
    return { draftId: draft.id };
  });
}

/** Marque ce destinataire comme ayant répondu ailleurs, et clôt si plus personne ne manque (« Clôturer la relance »). */
export async function markRepliedElsewhere(client: PoolClient, row: Locked, addresses: string[], at: Date, actor: Actor, today: string) {
  await client.query(
    `UPDATE mail_followup_recipients SET state = 'replied', state_at = $3 WHERE followup_id = $1 AND address = ANY($2) AND state <> 'replied'`,
    [row.id, addresses, at],
  );
  const left = (
    await client.query<{ n: number }>(
      "SELECT count(*)::int AS n FROM mail_followup_recipients WHERE followup_id = $1 AND state <> 'replied'",
      [row.id],
    )
  ).rows[0]!.n;
  if (left === 0) await close(client, row.id, row.task_item_id, "elsewhere", actor, today);
  else {
    await client.query("UPDATE mail_followups SET status = 'partial' WHERE id = $1", [row.id]);
    await refreshWaitingFor(client, row.id, row.task_item_id, actor, today);
  }
  return left;
}

export { ALREADY as FOLLOWUP_ALREADY_CLOSED };
