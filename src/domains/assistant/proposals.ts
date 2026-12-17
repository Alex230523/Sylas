import { z } from "zod";
import { AppError } from "../../lib/errors";
import { withTransaction, type Pool, type Queryable } from "../../lib/db";
import { audit, type Actor } from "../../lib/audit/audit";
import { emitEvent } from "../../lib/events/events";
import { notify } from "../../lib/notifications/notifications";
import { isLocalDate, localDate, localTime } from "../../lib/time";
import { createLocalEvent } from "../calendar/events";
import { createTask } from "../tasks/tasks";
import { requestTaskClose } from "../hub/close";
import { describeFileBooking, fileBooking, fileBookingSchema } from "../halloffame/bookings";
import { awayPlanSchema, describeAwayPlan, recordAwayPlan } from "../home/away";
import type { Keyring } from "../../lib/crypto/field-encryption";
import { planTaskInCalendar } from "../../automations/plan-task";
import { applyFlowFill, fillFlowSchema } from "../calendar/flow";
import { addBucketItem } from "../halloffame/bucket";
import { textToDoc } from "../notes/doc";
import { createNote } from "../notes/notes";
import { createPlace } from "../travel/places";

/**
 * Propositions d'action (ADR 0019) : l'assistant, Siri ou une automatisation
 * PROPOSE, Alex VALIDE. Rien n'est exécuté avant son clic sur « Valider ».
 *
 * Défenses :
 * - chaque type a un schéma strict, vérifié à la création ET à l'exécution ;
 * - la phrase montrée à Alex est écrite par SYLAS à partir des paramètres
 *   validés, jamais reprise du texte de l'IA (qui pourrait la déguiser) ;
 * - une proposition non décidée expire après 14 jours.
 */
export const PROPOSAL_KINDS = [
  "create_task",
  "create_event",
  "close_app_task",
  "plan_task",
  "file_booking",
  "set_away_mode",
  "fill_flow",
  "create_note",
  "add_visited_place",
  "add_bucket_item",
  "agent_action",
] as const;
export type ProposalKind = (typeof PROPOSAL_KINDS)[number];
export type ProposalSource = "assistant" | "siri" | "automation" | "agent";

const slug = z
  .string()
  .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/)
  .max(60);
const date = z.string().refine(isLocalDate, "date attendue au format AAAA-MM-JJ");
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "heure attendue au format HH:MM");

export const PROPOSAL_SCHEMAS = {
  create_task: z.object({
    title: z.string().trim().min(1).max(300),
    dueOn: date.nullable().default(null),
    contextId: slug.nullable().default(null),
    importance: z.number().int().min(1).max(4).default(2),
    estimateMinutes: z.number().int().min(5).max(720).nullable().default(null),
    notes: z.string().trim().max(2000).nullable().default(null),
  }),
  create_event: z.object({
    title: z.string().trim().min(1).max(300),
    date,
    // Sans heure : journée entière.
    time: time.nullable().default(null),
    durationMinutes: z.number().int().min(5).max(720).default(60),
    location: z.string().trim().max(300).nullable().default(null),
    contextId: slug.nullable().default(null),
  }),
  close_app_task: z.object({ itemId: z.uuid() }),
  plan_task: z.object({ taskId: z.uuid(), date, time, durationMinutes: z.number().int().min(5).max(720) }),
  // Lot 6 · « Réservation → tout se range » (ADR 0031) : billet, agenda, voyage, PDF.
  file_booking: fileBookingSchema,
  // Lot 9 · « Mode absence » (ADR 0035) : scènes de Home Assistant et réponse automatique, exécutées ensuite par la règle.
  set_away_mode: awayPlanSchema,
  // Périodes de flow (17 décembre 2026) : des tâches du carnet rangées dans une période, sans créer d'événement.
  fill_flow: fillFlowSchema,
  // Zone « Déposer » (17 décembre 2026) : ce qu'un texte collé contient, rangé là où ça va.
  create_note: z.object({
    title: z.string().trim().min(1).max(300),
    text: z.string().trim().max(5000).default(""),
    contextId: slug.nullable().default(null),
  }),
  add_visited_place: z.object({
    name: z.string().trim().min(1).max(200),
    countryCode: z
      .string()
      .regex(/^[A-Z]{2}$/)
      .nullable()
      .default(null),
    visitedOn: date.nullable().default(null),
  }),
  add_bucket_item: z.object({ text: z.string().trim().min(1).max(300) }),
  // Lot 17 (ADR 0050) : une action « sur validation » demandée par un agent. Alex valide CETTE action avec CES
  // paramètres ; l'entrée est revalidée par le schéma de l'action, et la matrice relue, au moment d'exécuter.
  agent_action: z.object({
    // Un agent de Réglages › Agents, ou l'assistant de SYLAS lui-même (lot 17, partie 3).
    agentId: z.union([z.uuid(), z.literal("assistant")]),
    action: z.string().regex(/^[a-z_]+(\.[a-z_]+)+$/),
    input: z.record(z.string(), z.unknown()),
  }),
} as const;

export type ProposalPayload<K extends ProposalKind> = z.infer<(typeof PROPOSAL_SCHEMAS)[K]>;

export type Proposal = {
  id: string;
  kind: ProposalKind;
  payload: Record<string, unknown>;
  summary: string;
  source: ProposalSource;
  conversationId: string | null;
  status: "proposed" | "accepted" | "rejected" | "failed" | "expired";
  createdAt: Date;
  decidedAt: Date | null;
  resultItemId: string | null;
  error: string | null;
};

type Row = {
  id: string;
  kind: ProposalKind;
  payload: Record<string, unknown>;
  summary: string;
  source: ProposalSource;
  conversation_id: string | null;
  status: Proposal["status"];
  created_at: Date;
  decided_at: Date | null;
  result_item_id: string | null;
  error: string | null;
};

const COLUMNS = `id, kind, payload, summary, source, conversation_id, status, created_at, decided_at, result_item_id, error`;

function toProposal(row: Row): Proposal {
  return {
    id: row.id,
    kind: row.kind,
    payload: row.payload,
    summary: row.summary,
    source: row.source,
    conversationId: row.conversation_id,
    status: row.status,
    createdAt: row.created_at,
    decidedAt: row.decided_at,
    resultItemId: row.result_item_id,
    error: row.error,
  };
}

export function isProposalKind(value: string): value is ProposalKind {
  return (PROPOSAL_KINDS as readonly string[]).includes(value);
}

function frenchDay(value: string): string {
  return new Intl.DateTimeFormat("fr-BE", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }).format(
    new Date(`${value}T12:00:00Z`),
  );
}

function clock(value: string): string {
  return value.replace(":", " h ");
}

/** Titres utiles à la phrase (tâche à planifier, tâche d'app à fermer), lus en base par SYLAS. */
/** Les paramètres d'une action demandée par un agent, lisibles : six au plus, chaque valeur entre guillemets et coupée. */
export function describeParams(input: Record<string, unknown>): string {
  const scalar = (v: unknown) => typeof v === "string" || typeof v === "number" || typeof v === "boolean";
  return Object.entries(input)
    .filter(([, v]) => v !== null && v !== undefined && v !== "")
    .slice(0, 6)
    .map(([k, v]) => {
      const text = scalar(v) ? String(v) : JSON.stringify(v);
      return `${k} : « ${text.replace(/\s+/g, " ").slice(0, 80)}${text.length > 80 ? "…" : ""} »`;
    })
    .join(", ");
}

async function titleOf(db: Queryable, itemId: string): Promise<string | null> {
  return (await db.query<{ title: string }>(`SELECT title FROM items WHERE id = $1`, [itemId])).rows[0]?.title ?? null;
}

/** « (Tigerstorm) » : le nom du contexte tel qu'Alex le voit (l'identifiant s'il n'existe plus). */
async function contextSuffix(db: Queryable, contextId: string | null): Promise<string> {
  if (!contextId) return "";
  const label = (await db.query<{ label: string }>(`SELECT label FROM contexts WHERE id = $1`, [contextId])).rows[0]?.label;
  return ` (${label ?? contextId})`;
}

/** La phrase montrée à Alex, écrite par SYLAS à partir des paramètres validés. */
export async function describeProposal(db: Queryable, kind: ProposalKind, payload: Record<string, unknown>): Promise<string> {
  switch (kind) {
    case "create_task": {
      const p = PROPOSAL_SCHEMAS.create_task.parse(payload);
      return `Créer la tâche « ${p.title} »${p.dueOn ? ` pour le ${frenchDay(p.dueOn)}` : ""}${await contextSuffix(db, p.contextId)}`;
    }
    case "create_event": {
      const p = PROPOSAL_SCHEMAS.create_event.parse(payload);
      const when = p.time
        ? `le ${frenchDay(p.date)} à ${clock(p.time)} (${p.durationMinutes} min)`
        : `le ${frenchDay(p.date)}, toute la journée`;
      return `Ajouter à l'agenda « ${p.title} » ${when}${p.location ? `, ${p.location}` : ""}`;
    }
    case "close_app_task": {
      const p = PROPOSAL_SCHEMAS.close_app_task.parse(payload);
      const row = (
        await db.query<{ title: string; label: string }>(
          `SELECT i.title, c.label FROM hub_tasks h JOIN items i ON i.id = h.item_id JOIN connectors c ON c.id = h.connector_id WHERE h.item_id = $1`,
          [p.itemId],
        )
      ).rows[0];
      if (!row) throw new AppError("INVALID_INPUT", "tâche d'application inconnue");
      return `Fermer dans ${row.label} la tâche « ${row.title} »`;
    }
    case "plan_task": {
      const p = PROPOSAL_SCHEMAS.plan_task.parse(payload);
      const title = await titleOf(db, p.taskId);
      if (!title) throw new AppError("INVALID_INPUT", "tâche inconnue");
      return `Bloquer ${p.durationMinutes} min le ${frenchDay(p.date)} à ${clock(p.time)} pour « ${title} »`;
    }
    case "file_booking":
      return describeFileBooking(db, PROPOSAL_SCHEMAS.file_booking.parse(payload));
    case "set_away_mode":
      return describeAwayPlan(db, PROPOSAL_SCHEMAS.set_away_mode.parse(payload));
    case "fill_flow": {
      const p = PROPOSAL_SCHEMAS.fill_flow.parse(payload);
      const block = (
        await db.query<{ label: string; start: string }>(
          `SELECT label, to_char(start_time, 'HH24:MI') AS start FROM flow_blocks WHERE id = $1 AND archived_at IS NULL`,
          [p.blockId],
        )
      ).rows[0];
      if (!block) throw new AppError("INVALID_INPUT", "période de flow inconnue");
      const titles: string[] = [];
      for (const id of p.taskIds) {
        const title = await titleOf(db, id);
        if (!title) throw new AppError("INVALID_INPUT", "tâche inconnue");
        titles.push(`« ${title} »`);
      }
      return `Ranger dans « ${block.label} » le ${frenchDay(p.date)} à ${clock(block.start)} : ${titles.join(", ")}`;
    }
    case "create_note": {
      const p = PROPOSAL_SCHEMAS.create_note.parse(payload);
      return `Créer la note « ${p.title} »${await contextSuffix(db, p.contextId)}`;
    }
    case "add_visited_place": {
      const p = PROPOSAL_SCHEMAS.add_visited_place.parse(payload);
      return p.visitedOn
        ? `Noter « ${p.name} » comme visité le ${frenchDay(p.visitedOn)}`
        : `Ajouter « ${p.name} » à tes lieux (date de visite à compléter sur sa fiche pour qu'il compte sur la carte)`;
    }
    case "add_bucket_item": {
      const p = PROPOSAL_SCHEMAS.add_bucket_item.parse(payload);
      return `Ajouter « ${p.text} » à la bucket list`;
    }
    case "agent_action": {
      const p = PROPOSAL_SCHEMAS.agent_action.parse(payload);
      // Le catalogue des actions importe les modules : il se charge à l'usage, pas au démarrage.
      const { getAction, isActionName } = await import("../../actions/registry");
      if (!isActionName(p.action)) throw new AppError("INVALID_INPUT", "action inconnue");
      const params = describeParams(p.input);
      const what = `${getAction(p.action).summary}${params ? ` — ${params}` : ""}`;
      if (p.agentId === "assistant") return `SYLAS propose : ${what}`;
      const agent = (await db.query<{ name: string }>(`SELECT name FROM agents WHERE id = $1`, [p.agentId])).rows[0];
      if (!agent) throw new AppError("INVALID_INPUT", "agent inconnu");
      return `L'agent « ${agent.name} » demande : ${what}`;
    }
  }
}

/** Enregistre une proposition (paramètres vérifiés), sans rien exécuter. */
export async function createProposal(
  db: Queryable,
  input: { kind: string; payload: unknown; source: ProposalSource; conversationId?: string | null },
  actor: Actor,
  options: { notify?: boolean } = {},
): Promise<Proposal> {
  if (!isProposalKind(input.kind)) throw new AppError("INVALID_INPUT", "type de proposition inconnu");
  const kind = input.kind;
  const parsed = PROPOSAL_SCHEMAS[kind].safeParse(input.payload);
  if (!parsed.success) throw new AppError("INVALID_INPUT", `proposition invalide : ${parsed.error.issues[0]?.message ?? "paramètres"}`);
  const payload = parsed.data as Record<string, unknown>;
  return withTransaction(db, async (client) => {
    const summary = await describeProposal(client, kind, payload);
    const row = (
      await client.query<Row>(
        `INSERT INTO ai_proposals (kind, payload, summary, source, conversation_id) VALUES ($1, $2, $3, $4, $5) RETURNING ${COLUMNS}`,
        [kind, JSON.stringify(payload), summary.slice(0, 500), input.source, input.conversationId ?? null],
      )
    ).rows[0]!;
    await emitEvent(client, { type: "ai.proposal_created", actor, payload: { kind, source: input.source } });
    if (options.notify) {
      await notify(client, {
        level: "info",
        title: "SYLAS te propose une action",
        body: summary.slice(0, 300),
        href: "/assistant#propositions",
        source: actor,
        dedupeKey: `proposition-${row.id}`,
      });
    }
    return toProposal(row);
  });
}

export async function getProposal(db: Queryable, id: string): Promise<Proposal | null> {
  if (!z.uuid().safeParse(id).success) return null;
  const row = (await db.query<Row>(`SELECT ${COLUMNS} FROM ai_proposals WHERE id = $1`, [id])).rows[0];
  return row ? toProposal(row) : null;
}

export async function listProposals(
  db: Queryable,
  options: { status?: Proposal["status"]; conversationId?: string; limit?: number } = {},
): Promise<Proposal[]> {
  const rows = await db.query<Row>(
    `SELECT ${COLUMNS} FROM ai_proposals
      WHERE ($1::text IS NULL OR status = $1) AND ($2::uuid IS NULL OR conversation_id = $2)
      ORDER BY created_at DESC LIMIT $3`,
    [options.status ?? null, options.conversationId ?? null, Math.min(Math.max(options.limit ?? 50, 1), 200)],
  );
  return rows.rows.map(toProposal);
}

type Meta = { ipAddress?: string | null; userAgent?: string | null };

/**
 * « Valider » : exécute la proposition dans une transaction. Si l'exécution
 * échoue (tâche déjà fermée, calendrier en lecture seule…), la proposition
 * passe « échouée » avec la raison, et rien n'est à moitié fait.
 */
export async function acceptProposal(pool: Pool, id: string, actor: Actor, meta: Meta = {}, keyring?: Keyring): Promise<Proposal> {
  const current = await getProposal(pool, id);
  if (!current) throw new AppError("NOT_FOUND");
  if (current.status !== "proposed") throw new AppError("CONFLICT", "cette proposition a déjà été décidée");
  try {
    return await withTransaction(pool, async (client) => {
      const locked = (await client.query<Row>(`SELECT ${COLUMNS} FROM ai_proposals WHERE id = $1 FOR UPDATE`, [id])).rows[0];
      if (!locked || locked.status !== "proposed") throw new AppError("CONFLICT", "cette proposition a déjà été décidée");
      const resultItemId = await execute(client, locked.kind, locked.payload, actor, keyring);
      const row = (
        await client.query<Row>(
          `UPDATE ai_proposals SET status = 'accepted', decided_at = now(), result_item_id = $2 WHERE id = $1 RETURNING ${COLUMNS}`,
          [id, resultItemId],
        )
      ).rows[0]!;
      await emitEvent(client, {
        type: "ai.proposal_decided",
        actor,
        itemId: resultItemId,
        payload: { kind: locked.kind, decision: "accepted" },
      });
      await audit(client, {
        actor,
        action: "ai.proposal_accepted",
        target: id,
        details: { kind: locked.kind, source: locked.source },
        ...meta,
      });
      return toProposal(row);
    });
  } catch (error) {
    if (!(error instanceof AppError) || (error.code === "CONFLICT" && error.message === "cette proposition a déjà été décidée"))
      throw error;
    const reason = error.message.slice(0, 300);
    return withTransaction(pool, async (client) => {
      const row = (
        await client.query<Row>(
          `UPDATE ai_proposals SET status = 'failed', decided_at = now(), error = $2 WHERE id = $1 AND status = 'proposed' RETURNING ${COLUMNS}`,
          [id, reason],
        )
      ).rows[0];
      if (!row) throw new AppError("CONFLICT", "cette proposition a déjà été décidée");
      await emitEvent(client, { type: "ai.proposal_decided", actor, payload: { kind: row.kind, decision: "failed" } });
      return toProposal(row);
    });
  }
}

async function execute(
  client: Queryable,
  kind: ProposalKind,
  raw: Record<string, unknown>,
  actor: Actor,
  keyring?: Keyring,
): Promise<string | null> {
  switch (kind) {
    case "create_task": {
      const p = PROPOSAL_SCHEMAS.create_task.parse(raw);
      const task = await createTask(
        client,
        {
          title: p.title,
          dueOn: p.dueOn,
          contextId: p.contextId,
          importance: p.importance,
          estimateMinutes: p.estimateMinutes,
          notes: p.notes,
        },
        actor,
      );
      return task.id;
    }
    case "create_event": {
      const p = PROPOSAL_SCHEMAS.create_event.parse(raw);
      const event = await createLocalEvent(
        client,
        {
          title: p.title,
          contextId: p.contextId,
          location: p.location,
          allDay: !p.time,
          startDate: p.date,
          startTime: p.time,
          durationMinutes: p.durationMinutes,
        },
        actor,
      );
      return event.id;
    }
    case "close_app_task": {
      const p = PROPOSAL_SCHEMAS.close_app_task.parse(raw);
      await requestTaskClose(client, p.itemId, actor);
      return p.itemId;
    }
    case "plan_task": {
      const p = PROPOSAL_SCHEMAS.plan_task.parse(raw);
      const { event } = await planTaskInCalendar(
        client,
        p.taskId,
        { date: p.date, time: p.time, durationMinutes: p.durationMinutes },
        actor,
      );
      return event.id;
    }
    case "file_booking": {
      // Les PDF rangés dans Documents sont chiffrés en attendant leur téléchargement : il faut le trousseau.
      if (!keyring) throw new AppError("UNAVAILABLE", "trousseau indisponible pour ranger les pièces jointes");
      return fileBooking(client, keyring, PROPOSAL_SCHEMAS.file_booking.parse(raw), actor);
    }
    case "fill_flow": {
      const p = PROPOSAL_SCHEMAS.fill_flow.parse(raw);
      await applyFlowFill(client, p, actor);
      return null;
    }
    case "create_note": {
      const p = PROPOSAL_SCHEMAS.create_note.parse(raw);
      return createNote(client, { title: p.title, body: p.text ? textToDoc(p.text) : undefined, contextId: p.contextId }, actor);
    }
    case "add_visited_place": {
      const p = PROPOSAL_SCHEMAS.add_visited_place.parse(raw);
      return createPlace(client, { name: p.name, kind: "other", countryCode: p.countryCode, visitedOn: p.visitedOn }, actor, {
        today: localDate(),
      });
    }
    case "add_bucket_item":
      return addBucketItem(client, PROPOSAL_SCHEMAS.add_bucket_item.parse(raw).text, actor);
    case "agent_action": {
      const p = PROPOSAL_SCHEMAS.agent_action.parse(raw);
      const { runAction } = await import("../../actions/run");
      const { isActionName } = await import("../../actions/registry");
      const { resultId } = await import("../../actions/gateway");
      if (!isActionName(p.action)) throw new AppError("INVALID_INPUT", "action inconnue");
      // L'agent agit avec la validation d'Alex : la couche d'actions relit la matrice et ce qui est ouvert à
      // l'agent (révoqué, module fermé, action devenue interdite : refusé), dans la transaction de la décision.
      const result = await runAction(
        client,
        { kind: "agent", agentId: p.agentId, approved: true },
        p.action,
        p.input,
        {},
        {
          keyring: keyring ? () => keyring : undefined,
        },
      );
      const id = resultId(result);
      return id && (await client.query(`SELECT 1 FROM items WHERE id = $1`, [id])).rowCount ? id : null;
    }
    case "set_away_mode":
      // Seulement le plan : la règle « Mode absence » pose ensuite scènes et réponses, hors de cette transaction.
      return recordAwayPlan(client, PROPOSAL_SCHEMAS.set_away_mode.parse(raw), actor);
  }
}

export async function rejectProposal(db: Queryable, id: string, actor: Actor, meta: Meta = {}): Promise<Proposal> {
  if (!z.uuid().safeParse(id).success) throw new AppError("NOT_FOUND");
  return withTransaction(db, async (client) => {
    const row = (
      await client.query<Row>(
        `UPDATE ai_proposals SET status = 'rejected', decided_at = now() WHERE id = $1 AND status = 'proposed' RETURNING ${COLUMNS}`,
        [id],
      )
    ).rows[0];
    if (!row) {
      const exists = await client.query(`SELECT 1 FROM ai_proposals WHERE id = $1`, [id]);
      throw exists.rowCount ? new AppError("CONFLICT", "cette proposition a déjà été décidée") : new AppError("NOT_FOUND");
    }
    await emitEvent(client, { type: "ai.proposal_decided", actor, payload: { kind: row.kind, decision: "rejected" } });
    await audit(client, { actor, action: "ai.proposal_rejected", target: id, details: { kind: row.kind, source: row.source }, ...meta });
    return toProposal(row);
  });
}

/** Ménage : une proposition non décidée depuis 14 jours n'a plus de sens. */
export async function expireOldProposals(db: Queryable, now = new Date(), days = 14): Promise<number> {
  const result = await db.query(
    `UPDATE ai_proposals SET status = 'expired', decided_at = $1 WHERE status = 'proposed' AND created_at < $1::timestamptz - make_interval(days => $2)`,
    [now, days],
  );
  return result.rowCount ?? 0;
}

/** Nombre de propositions qui attendent Alex (pastille du menu, cockpit). */
export async function pendingProposalCount(db: Queryable): Promise<number> {
  return (await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM ai_proposals WHERE status = 'proposed'`)).rows[0]?.n ?? 0;
}

/** Créneau lisible d'un instant, pour les phrases des automatisations. */
export function slotLabel(start: Date): { date: string; time: string } {
  return { date: localDate(start), time: localTime(start) };
}
