import type { Queryable } from "./db";

/**
 * Les agents (lot 17, ADR 0047 et 0050), au niveau du socle : la couche
 * d'actions s'en sert pour décider, à chaque demande, ce qu'une IA peut
 * faire — comme les espaces d'un proche (`spaces.ts`).
 */

/** ADR 0050 : ce qu'une IA peut faire seule, ce qui demande la validation d'Alex, ce qui lui est interdit. */
export type AgentPolicy = "autonomous" | "validation" | "forbidden";
export const AGENT_POLICIES = ["autonomous", "validation", "forbidden"] as const satisfies readonly AgentPolicy[];

/**
 * Jamais ouverts à un agent externe : ce qu'il lit entre dans sa mémoire chez
 * son fournisseur (ADR 0047). La base le refuse aussi (contrainte de `agents`).
 */
export const CLOSED_MODULES = ["sante", "journal", "finances"] as const;

/** L'assistant de SYLAS lui-même : pas de jeton, tous les modules, la politique de chaque action telle quelle. */
export const ASSISTANT_AGENT = "assistant";

export type AgentGrant = {
  /** Faux si l'agent est révoqué, expiré, inconnu, ou si l'arrêt général est posé. */
  active: boolean;
  /** Les modules ouverts ; `null` pour l'assistant de SYLAS (tous). */
  modules: readonly string[] | null;
  /** Écarts choisis par Alex, action par action. */
  overrides: Readonly<Record<string, AgentPolicy>>;
};

/**
 * La politique d'une action pour un agent : celle de l'action, sauf écart
 * choisi par Alex. Une action interdite aux agents le reste toujours : aucun
 * écart ne l'ouvre (santé, proches, ce qui donne des droits).
 */
export function effectivePolicy(base: AgentPolicy, override: AgentPolicy | undefined): AgentPolicy {
  if (base === "forbidden") return "forbidden";
  return override ?? base;
}

/** Un module qu'un agent peut lire et où il peut agir. */
export function agentOpensModule(grant: AgentGrant, module: string): boolean {
  if (grant.modules === null) return true;
  return !(CLOSED_MODULES as readonly string[]).includes(module) && grant.modules.includes(module);
}

export async function agentsPaused(db: Queryable): Promise<boolean> {
  const row = (await db.query<{ paused: boolean }>(`SELECT agents_paused_at IS NOT NULL AS paused FROM ai_settings`)).rows[0];
  return row?.paused ?? false;
}

/**
 * Ce qu'un agent peut faire, relu en base à chaque décision : une révocation,
 * une date passée ou l'arrêt général valent tout de suite, même pour une
 * demande déjà en route.
 */
export async function loadAgentGrant(db: Queryable, agentId: string): Promise<AgentGrant> {
  const closed: AgentGrant = { active: false, modules: [], overrides: {} };
  if (await agentsPaused(db)) return closed;
  if (agentId === ASSISTANT_AGENT) return { active: true, modules: null, overrides: {} };
  if (!/^[0-9a-f-]{36}$/.test(agentId)) return closed;
  const agent = (
    await db.query<{ modules: string[] }>(`SELECT modules FROM agents WHERE id = $1 AND revoked_at IS NULL AND expires_at > now()`, [
      agentId,
    ])
  ).rows[0];
  if (!agent) return closed;
  const overrides = (
    await db.query<{ action_name: string; policy: AgentPolicy }>(`SELECT action_name, policy FROM agent_policies WHERE agent_id = $1`, [
      agentId,
    ])
  ).rows;
  return { active: true, modules: agent.modules, overrides: Object.fromEntries(overrides.map((o) => [o.action_name, o.policy])) };
}
