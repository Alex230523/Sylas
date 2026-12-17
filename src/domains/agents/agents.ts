import { randomBytes } from "node:crypto";
import { z } from "zod";
import { AGENT_POLICIES, CLOSED_MODULES, type AgentPolicy } from "../../lib/agents";
import { audit, type Actor } from "../../lib/audit/audit";
import { sha256 } from "../../lib/crypto/field-encryption";
import { withTransaction, type Queryable } from "../../lib/db";
import { AppError } from "../../lib/errors";
import { emitEvent } from "../../lib/events/events";
import { MODULES } from "../../lib/modules/registry";
import { patchOf } from "../../lib/patch";

/**
 * Les agents (lot 17, ADR 0047) : Claude Desktop, Claude Code, plus tard
 * ChatGPT ou Dot. Un agent est une identité : un jeton montré une seule fois
 * (la base n'en garde que l'empreinte), les modules qu'Alex lui ouvre, un
 * débit, une date de fin, un journal. Il n'agit que par les actions
 * (ADR 0045), selon la matrice d'autonomie (ADR 0050) ; jamais par SQL.
 */
export const AGENT_TOKEN_PREFIX = "sylas_agt_";
export const AGENT_CLIENTS = ["claude-desktop", "claude-code", "chatgpt", "dot", "autre"] as const;
export type AgentClient = (typeof AGENT_CLIENTS)[number];
export const CLIENT_LABELS: Record<AgentClient, string> = {
  "claude-desktop": "Claude Desktop",
  "claude-code": "Claude Code",
  chatgpt: "ChatGPT",
  dot: "Dot",
  autre: "Autre",
};

/** Les modules qu'on peut ouvrir à un agent : tous, sauf santé, journal et finances. */
export const OPENABLE_MODULES = MODULES.filter((m) => !(CLOSED_MODULES as readonly string[]).includes(m.id)).map((m) => m.id);

export type Agent = {
  id: string;
  name: string;
  client: AgentClient;
  hint: string;
  modules: string[];
  perMinute: number;
  perDay: number;
  expiresAt: Date;
  /** Calculé par la base, à l'heure de la base. */
  expired: boolean;
  createdAt: Date;
  lastUsedAt: Date | null;
  revokedAt: Date | null;
};

const moduleId = z.string().refine((m) => OPENABLE_MODULES.includes(m), "module inconnu, ou jamais ouvert à un agent");

export const agentInputSchema = z.object({
  name: z.string().trim().min(1).max(60),
  client: z.enum(AGENT_CLIENTS).default("claude-desktop"),
  // Pas de `.transform` ici : `patchOf` doit voir la valeur par défaut pour la retirer.
  modules: z.array(moduleId).max(OPENABLE_MODULES.length).default([]),
  perMinute: z.number().int().min(1).max(120).default(20),
  perDay: z.number().int().min(1).max(5000).default(300),
  /** Durée de validité : au bout, le jeton ne vaut plus rien. */
  validDays: z.number().int().min(1).max(365).default(90),
});
export const agentPatchSchema = patchOf(agentInputSchema.omit({ client: true }));

type Row = {
  id: string;
  name: string;
  client: AgentClient;
  token_hint: string;
  modules: string[];
  per_minute: number;
  per_day: number;
  expires_at: Date;
  expired: boolean;
  created_at: Date;
  last_used_at: Date | null;
  revoked_at: Date | null;
};
const COLUMNS =
  "id, name, client, token_hint, modules, per_minute, per_day, expires_at, expires_at <= now() AS expired, created_at, last_used_at, revoked_at";
const toAgent = (r: Row): Agent => ({
  id: r.id,
  name: r.name,
  client: r.client,
  hint: r.token_hint,
  modules: r.modules,
  perMinute: r.per_minute,
  perDay: r.per_day,
  expiresAt: r.expires_at,
  expired: r.expired,
  createdAt: r.created_at,
  lastUsedAt: r.last_used_at,
  revokedAt: r.revoked_at,
});

const uniqueSorted = (list: readonly string[]) => [...new Set(list)].sort();

type Meta = { ipAddress?: string | null; userAgent?: string | null };

export async function listAgents(db: Queryable): Promise<Agent[]> {
  return (await db.query<Row>(`SELECT ${COLUMNS} FROM agents ORDER BY revoked_at NULLS FIRST, created_at DESC`)).rows.map(toAgent);
}

export async function getAgent(db: Queryable, id: string): Promise<Agent | undefined> {
  if (!z.uuid().safeParse(id).success) return undefined;
  const row = (await db.query<Row>(`SELECT ${COLUMNS} FROM agents WHERE id = $1`, [id])).rows[0];
  return row && toAgent(row);
}

/** Crée un agent et rend son jeton EN CLAIR, une seule fois. */
export async function createAgent(
  db: Queryable,
  input: z.input<typeof agentInputSchema>,
  actor: Actor,
  meta: Meta = {},
): Promise<{ agent: Agent; token: string }> {
  const data = agentInputSchema.parse(input);
  const token = `${AGENT_TOKEN_PREFIX}${randomBytes(32).toString("base64url")}`;
  return withTransaction(db, async (client) => {
    const row = (
      await client.query<Row>(
        `INSERT INTO agents (name, client, token_hash, token_hint, modules, per_minute, per_day, expires_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, now() + make_interval(days => $8)) RETURNING ${COLUMNS}`,
        [data.name, data.client, sha256(token), token.slice(-4), uniqueSorted(data.modules), data.perMinute, data.perDay, data.validDays],
      )
    ).rows[0]!;
    await emitEvent(client, { type: "agent.created", actor, payload: { client: data.client, modules: uniqueSorted(data.modules).length } });
    await audit(client, {
      actor,
      action: "agents.created",
      target: row.id,
      details: { client: data.client, modules: uniqueSorted(data.modules), validDays: data.validDays },
      ...meta,
    });
    return { agent: toAgent(row), token };
  });
}

export async function updateAgent(
  db: Queryable,
  id: string,
  patch: z.input<typeof agentPatchSchema>,
  actor: Actor,
  meta: Meta = {},
): Promise<Agent> {
  const data = agentPatchSchema.parse(patch);
  return withTransaction(db, async (client) => {
    const row = (
      await client.query<Row>(
        `UPDATE agents SET
           name = COALESCE($2, name),
           modules = COALESCE($3, modules),
           per_minute = COALESCE($4, per_minute),
           per_day = COALESCE($5, per_day),
           expires_at = CASE WHEN $6::int IS NULL THEN expires_at ELSE now() + make_interval(days => $6::int) END
         WHERE id = $1 AND revoked_at IS NULL RETURNING ${COLUMNS}`,
        [
          id,
          data.name ?? null,
          data.modules ? uniqueSorted(data.modules) : null,
          data.perMinute ?? null,
          data.perDay ?? null,
          data.validDays ?? null,
        ],
      )
    ).rows[0];
    if (!row) throw new AppError("NOT_FOUND", "agent introuvable ou révoqué");
    await emitEvent(client, { type: "agent.updated", actor, payload: { modules: row.modules.length } });
    await audit(client, { actor, action: "agents.updated", target: id, details: { fields: Object.keys(data) }, ...meta });
    return toAgent(row);
  });
}

export async function revokeAgent(db: Queryable, id: string, actor: Actor, meta: Meta = {}): Promise<void> {
  await withTransaction(db, async (client) => {
    const result = await client.query(`UPDATE agents SET revoked_at = now() WHERE id = $1 AND revoked_at IS NULL`, [id]);
    if (!result.rowCount) throw new AppError("NOT_FOUND", "agent introuvable ou déjà révoqué");
    await emitEvent(client, { type: "agent.revoked", actor, payload: {} });
    await audit(client, { actor, action: "agents.revoked", target: id, ...meta });
  });
}

/** Les écarts d'un agent à la matrice, action par action. */
export async function listAgentPolicies(db: Queryable, agentId: string): Promise<Record<string, AgentPolicy>> {
  const rows = (
    await db.query<{ action_name: string; policy: AgentPolicy }>(`SELECT action_name, policy FROM agent_policies WHERE agent_id = $1`, [
      agentId,
    ])
  ).rows;
  return Object.fromEntries(rows.map((r) => [r.action_name, r.policy]));
}

export const agentPolicyInputSchema = z.object({
  agentId: z.uuid(),
  action: z.string().regex(/^[a-z_]+(\.[a-z_]+)+$/),
  /** `null` : revenir à la politique de l'action. */
  policy: z.enum(AGENT_POLICIES).nullable(),
});

/**
 * Pose (ou retire) l'écart d'un agent pour une action. La couche d'actions
 * vérifie que l'action existe et n'est pas interdite aux agents ; ici, on
 * n'écrit que ce qu'Alex a choisi.
 */
export async function setAgentPolicy(
  db: Queryable,
  input: z.input<typeof agentPolicyInputSchema>,
  actor: Actor,
  meta: Meta = {},
): Promise<void> {
  const { agentId, action, policy } = agentPolicyInputSchema.parse(input);
  await withTransaction(db, async (client) => {
    const agent = (await client.query(`SELECT 1 FROM agents WHERE id = $1 AND revoked_at IS NULL`, [agentId])).rowCount;
    if (!agent) throw new AppError("NOT_FOUND", "agent introuvable ou révoqué");
    if (policy === null) {
      await client.query(`DELETE FROM agent_policies WHERE agent_id = $1 AND action_name = $2`, [agentId, action]);
    } else {
      await client.query(
        `INSERT INTO agent_policies (agent_id, action_name, policy) VALUES ($1, $2, $3)
         ON CONFLICT (agent_id, action_name) DO UPDATE SET policy = EXCLUDED.policy, updated_at = now()`,
        [agentId, action, policy],
      );
    }
    await emitEvent(client, { type: "agent.policy_changed", actor, payload: { policy: policy ?? "default" } });
    await audit(client, { actor, action: "agents.policy_set", target: agentId, details: { action, policy }, ...meta });
  });
}

/** L'arrêt général : aucun agent ne lit ni n'agit tant qu'il est posé, l'assistant compris. */
export async function setAgentsPaused(db: Queryable, paused: boolean, actor: Actor, meta: Meta = {}): Promise<void> {
  await withTransaction(db, async (client) => {
    await client.query(`UPDATE ai_settings SET agents_paused_at = CASE WHEN $1 THEN COALESCE(agents_paused_at, now()) END`, [paused]);
    await emitEvent(client, { type: "agents.paused", actor, payload: { paused } });
    await audit(client, { actor, action: paused ? "agents.paused" : "agents.resumed", ...meta });
  });
}

/**
 * Retrouve l'agent d'un jeton : non révoqué, pas expiré. Note la date
 * d'utilisation. L'arrêt général est vérifié à chaque lecture ou action, pas
 * ici : un agent arrêté reste reconnu, et son refus va au journal.
 */
export async function authenticateAgent(db: Queryable, token: string): Promise<Agent | null> {
  if (!token.startsWith(AGENT_TOKEN_PREFIX) || token.length > 200) return null;
  const row = (
    await db.query<Row>(
      `UPDATE agents SET last_used_at = now() WHERE token_hash = $1 AND revoked_at IS NULL AND expires_at > now() RETURNING ${COLUMNS}`,
      [sha256(token)],
    )
  ).rows[0];
  return row ? toAgent(row) : null;
}

export type CallKind = "read" | "action";
export type CallOutcome = "ok" | "proposed" | "denied" | "limited" | "error";
export type AgentCall = { at: Date; kind: CallKind; name: string; outcome: CallOutcome };

/**
 * Le débit d'un agent : par minute et par jour, compté dans son journal
 * (qui survit à un redémarrage). Un dépassement est noté, puis refusé.
 */
export async function checkAgentRate(db: Queryable, agent: Pick<Agent, "id" | "perMinute" | "perDay">): Promise<boolean> {
  const counts = (
    await db.query<{ minute: number; day: number }>(
      `SELECT count(*) FILTER (WHERE at > now() - interval '1 minute')::int AS minute,
              count(*) FILTER (WHERE at > now() - interval '1 day')::int AS day
         FROM agent_calls WHERE agent_id = $1 AND at > now() - interval '1 day' AND outcome <> 'limited'`,
      [agent.id],
    )
  ).rows[0]!;
  return counts.minute < agent.perMinute && counts.day < agent.perDay;
}

/** Note un appel au journal de l'agent : le nom et l'issue, jamais les paramètres. Garde 90 jours. */
export async function recordAgentCall(db: Queryable, agentId: string, kind: CallKind, name: string, outcome: CallOutcome): Promise<void> {
  const safeName = /^[a-z_]+(\.[a-z_]+)*$/.test(name) && name.length <= 80 ? name : "inconnu";
  await db.query(`INSERT INTO agent_calls (agent_id, kind, name, outcome) VALUES ($1, $2, $3, $4)`, [agentId, kind, safeName, outcome]);
  await db.query(`DELETE FROM agent_calls WHERE agent_id = $1 AND at < now() - interval '90 days'`, [agentId]);
}

export async function listAgentCalls(db: Queryable, agentId: string, limit = 30): Promise<AgentCall[]> {
  return (
    await db.query<AgentCall>(`SELECT at, kind, name, outcome FROM agent_calls WHERE agent_id = $1 ORDER BY at DESC, id DESC LIMIT $2`, [
      agentId,
      Math.min(Math.max(limit, 1), 200),
    ])
  ).rows;
}
