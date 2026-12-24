import { z } from "zod";
import type { ToolDefinition } from "../ai/claude";
import { ASSISTANT_TOOLS } from "../ai/prompts/assistant";
import { untrusted } from "../ai/untrusted";
import { checkAgentRate, recordAgentCall, type Agent, type CallKind, type CallOutcome } from "../domains/agents/agents";
import { createProposal } from "../domains/assistant/proposals";
import { executeTool, type ToolOutcome } from "../domains/assistant/tools";
import type { WeatherDeps } from "../domains/assistant/weather";
import { agentOpensModule, effectivePolicy, loadAgentGrant, type AgentGrant, type AgentPolicy } from "../lib/agents";
import type { Keyring } from "../lib/crypto/field-encryption";
import type { Pool } from "../lib/db";
import { AppError } from "../lib/errors";
import { ITEM_KINDS } from "../lib/items/kinds";
import { searchItems } from "../lib/search/search";
import type { ActionContext, ActionServices } from "./action";
import { runAction } from "./run";
import { getAction, isActionName, listActions, type ActionName } from "./registry";

/**
 * La passerelle des agents (lot 17, ADR 0047 et 0050) : ce qu'un agent
 * externe (Claude Desktop, Claude Code… par le serveur MCP local) peut lire
 * et faire, et rien d'autre.
 *
 * - Lire : quelques outils de lecture de l'assistant, chacun rattaché à un
 *   module ; un module fermé à l'agent ne se lit pas.
 * - Agir : les actions du catalogue (ADR 0045), selon la matrice
 *   d'autonomie. « Seul » s'exécute ; « sur validation » devient une
 *   proposition dans « À valider » ; « interdit » est refusé et inscrit à
 *   l'audit. Jamais de SQL.
 * - Avant tout : l'arrêt général, la révocation, la date de fin et le débit,
 *   relus en base à chaque appel ; chaque appel va au journal de l'agent
 *   (le nom et l'issue, jamais les paramètres).
 */

/**
 * Les outils de lecture ouverts aux agents, et le module dont chacun dépend.
 * La recherche (« * ») est ouverte à tout agent : ses résultats sont réduits
 * aux modules qui lui sont ouverts.
 */
export const AGENT_READS: Record<string, string> = {
  chercher: "*",
  lister_taches: "taches",
  agenda: "agenda",
  meteo: "cockpit",
  mails_a_traiter: "mails",
  lire_mail: "mails",
  colis: "mails",
  mega_hub: "mega-hub",
  documents: "documents",
  voyages: "voyages",
};

export type AgentActionSpec = {
  name: string;
  module: string;
  summary: string;
  policy: Exclude<AgentPolicy, "forbidden">;
  inputSchema: Record<string, unknown>;
};

export type AgentCatalog = {
  agent: { name: string; modules: string[]; expiresAt: string };
  tools: ToolDefinition[];
  actions: AgentActionSpec[];
};

type Deps = { keyring?: Keyring; weather?: WeatherDeps };
type Meta = ActionContext["meta"];

/** Le schéma JSON de l'entrée d'une action, tel qu'un agent doit l'envoyer. */
export function actionInputSchema(name: ActionName): Record<string, unknown> {
  const schema = z.toJSONSchema(getAction(name).input, { io: "input", unrepresentable: "any" }) as Record<string, unknown>;
  delete schema.$schema;
  return schema;
}

/** Ce que l'agent peut faire, selon ce qu'Alex lui accorde : jamais une action qu'il ne pourrait pas appeler. */
export function catalogFor(agent: Pick<Agent, "name" | "modules" | "expiresAt">, grant: AgentGrant): AgentCatalog {
  const tools = ASSISTANT_TOOLS.filter((t) => readOpen(grant, t.name));
  const actions: AgentActionSpec[] = [];
  for (const action of listActions()) {
    if (!agentOpensModule(grant, action.module)) continue;
    const policy = effectivePolicy(action.agents, grant.overrides[action.name]);
    if (policy === "forbidden") continue;
    actions.push({
      name: action.name,
      module: action.module,
      summary: action.summary,
      policy,
      inputSchema: actionInputSchema(action.name as ActionName),
    });
  }
  return { agent: { name: agent.name, modules: agent.modules, expiresAt: agent.expiresAt.toISOString() }, tools, actions };
}

export async function agentCatalog(pool: Pool, agent: Agent): Promise<AgentCatalog> {
  const grant = await openGate(pool, agent, "read", "catalogue");
  await recordAgentCall(pool, agent.id, "read", "catalogue", "ok");
  return catalogFor(agent, grant);
}

function readOpen(grant: AgentGrant, tool: string): boolean {
  const moduleId = AGENT_READS[tool];
  return moduleId === "*" || (moduleId !== undefined && agentOpensModule(grant, moduleId));
}

/** Arrêt général, révocation, date de fin, puis débit : relus à chaque appel. */
async function openGate(pool: Pool, agent: Agent, kind: CallKind, name: string): Promise<AgentGrant> {
  const grant = await loadAgentGrant(pool, agent.id);
  if (!grant.active) {
    await recordAgentCall(pool, agent.id, kind, name, "denied");
    throw new AppError("FORBIDDEN", "agents arrêtés, ou agent révoqué ou expiré");
  }
  if (!(await checkAgentRate(pool, agent))) {
    await recordAgentCall(pool, agent.id, kind, name, "limited");
    throw new AppError("RATE_LIMITED", "débit de l'agent dépassé (par minute ou par jour)");
  }
  return grant;
}

/** Une lecture. Le résultat d'un contenu venu de l'extérieur (mail, document) reste encadré : une donnée, jamais un ordre. */
export async function callAgentRead(
  pool: Pool,
  agent: Agent,
  tool: string,
  input: Record<string, unknown>,
  deps: Deps = {},
): Promise<{ content: string; external: boolean }> {
  const grant = await openGate(pool, agent, "read", tool in AGENT_READS ? tool : "inconnu");
  const moduleId = AGENT_READS[tool];
  if (!readOpen(grant, tool)) {
    await recordAgentCall(pool, agent.id, "read", moduleId ? tool : "inconnu", "denied");
    throw new AppError("FORBIDDEN", moduleId ? `le module « ${moduleId} » n'est pas ouvert à cet agent` : "outil inconnu");
  }
  try {
    const result =
      tool === "chercher"
        ? await search(pool, grant, input)
        : await executeTool(tool, input, {
            pool,
            // Aucune conversation : marquée « contaminée », aucune proposition ne peut en sortir.
            conversationId: "00000000-0000-4000-8000-000000000000",
            channel: "web",
            tainted: true,
            now: new Date(),
            keyring: deps.keyring,
            weather: deps.weather,
          });
    if (result.isError) {
      await recordAgentCall(pool, agent.id, "read", tool, "error");
      throw new AppError("INVALID_INPUT", result.content.slice(0, 300));
    }
    await recordAgentCall(pool, agent.id, "read", tool, "ok");
    return { content: result.content, external: result.external === true };
  } catch (error) {
    if (!(error instanceof AppError)) await recordAgentCall(pool, agent.id, "read", tool, "error");
    throw error instanceof z.ZodError ? new AppError("INVALID_INPUT", "paramètres invalides") : error;
  }
}

/** La recherche ⌘K, réduite aux modules ouverts à l'agent ; jamais la santé. */
async function search(pool: Pool, grant: AgentGrant, input: Record<string, unknown>): Promise<ToolOutcome> {
  const p = z.object({ texte: z.string().trim().min(1).max(200) }).parse(input);
  const results = (await searchItems(pool, { q: p.texte, limit: 30 }))
    .filter((r) => {
      const moduleId = (ITEM_KINDS as Record<string, { module: string }>)[r.kind]?.module;
      return moduleId !== undefined && moduleId !== "sante" && agentOpensModule(grant, moduleId);
    })
    .slice(0, 10);
  if (!results.length) return { content: "Aucun résultat." };
  const text = results.map((r) => `- [${r.id}] ${r.kind} : ${r.title}${r.context_label ? ` (${r.context_label})` : ""}`).join("\n");
  const external = results.some((r) => ["mail", "app_request", "parcel", "app_task", "document"].includes(r.kind));
  return external ? { content: untrusted("donnees_externes", text), external } : { content: text };
}

export type AgentActionResult = { status: "done"; id: string | null } | { status: "proposed"; proposalId: string; summary: string };

/**
 * Une action. La politique se lit ici pour savoir s'il faut proposer, puis
 * `runAction` décide à nouveau, sur ce qu'il relit lui-même : la passerelle
 * n'est jamais la seule barrière.
 */
export async function callAgentAction(
  pool: Pool,
  agent: Agent,
  name: string,
  input: unknown,
  meta: Meta = {},
  services: ActionServices = {},
): Promise<AgentActionResult> {
  const known = isActionName(name);
  const grant = await openGate(pool, agent, "action", known ? name : "inconnu");
  if (!known) {
    await recordAgentCall(pool, agent.id, "action", "inconnu", "denied");
    throw new AppError("NOT_FOUND", "action inconnue");
  }
  const action = getAction(name);
  const policy = agentOpensModule(grant, action.module) ? effectivePolicy(action.agents, grant.overrides[name]) : "forbidden";
  if (policy === "validation") {
    const parsed = action.input.safeParse(input);
    if (!parsed.success) {
      await recordAgentCall(pool, agent.id, "action", name, "error");
      throw new AppError("INVALID_INPUT", `paramètres invalides : ${parsed.error.issues[0]?.message ?? "entrée"}`);
    }
    const proposal = await createProposal(
      pool,
      { kind: "agent_action", payload: { agentId: agent.id, action: name, input }, source: "agent" },
      "ai",
      { notify: true },
    );
    await recordAgentCall(pool, agent.id, "action", name, "proposed");
    return { status: "proposed", proposalId: proposal.id, summary: proposal.summary };
  }
  let outcome: CallOutcome = "ok";
  try {
    const result = await runAction(pool, { kind: "agent", agentId: agent.id }, name, input, meta, services);
    return { status: "done", id: resultId(result) };
  } catch (error) {
    outcome = error instanceof AppError && error.code === "FORBIDDEN" ? "denied" : "error";
    throw error instanceof z.ZodError
      ? new AppError("INVALID_INPUT", `paramètres invalides : ${error.issues[0]?.message ?? "entrée"}`)
      : error;
  } finally {
    await recordAgentCall(pool, agent.id, "action", name, outcome);
  }
}

/** L'identifiant de ce qu'une action a créé ou touché, s'il y en a un : l'agent n'en reçoit pas plus. */
export function resultId(result: unknown): string | null {
  if (typeof result === "string" && /^[0-9a-f-]{36}$/.test(result)) return result;
  if (result && typeof result === "object") {
    const record = result as Record<string, unknown>;
    for (const key of ["id", "itemId"]) if (typeof record[key] === "string") return record[key] as string;
  }
  return null;
}
