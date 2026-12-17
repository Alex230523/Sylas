import { z } from "zod";
import { createProposal, type Proposal } from "../domains/assistant/proposals";
import { ASSISTANT_AGENT, effectivePolicy, loadAgentGrant } from "../lib/agents";
import type { Keyring } from "../lib/crypto/field-encryption";
import type { Pool } from "../lib/db";
import { AppError } from "../lib/errors";
import { MODULES } from "../lib/modules/registry";
import { actionInputSchema, catalogFor, resultId } from "./gateway";
import { getAction, isActionName, type ActionName } from "./registry";
import { runAction } from "./run";

/**
 * L'assistant de SYLAS agit par les actions (lot 17, partie 3 ; ADR 0050).
 * Il est l'agent `assistant` : la couche d'actions applique la même matrice
 * qu'à un agent externe — « seul » s'exécute, « sur validation » devient une
 * proposition dans « À valider », « interdit » est refusé — et l'arrêt
 * général le coupe. Une conversation qui a lu un contenu externe ne peut plus
 * rien faire (vérifié avant d'arriver ici, `tools.ts`).
 */
const POLICY_LABELS = { autonomous: "seul", validation: "sur validation" } as const;

export type AssistantActOutcome = { content: string; isError?: boolean; proposal?: Proposal };

async function catalog(pool: Pool) {
  const grant = await loadAgentGrant(pool, ASSISTANT_AGENT);
  if (!grant.active) throw new AppError("FORBIDDEN", "arrêt général des agents : SYLAS n'agit plus jusqu'à la reprise");
  return { grant, actions: catalogFor({ name: "Assistant", modules: [], expiresAt: new Date(0) }, grant).actions };
}

/** Sans module : les modules et leur nombre d'actions (la liste complète ferait deux cents lignes). Avec : les actions. */
export async function assistantActions(pool: Pool, only: string | null): Promise<string> {
  const { actions } = await catalog(pool);
  if (!only) {
    const counts = new Map<string, number>();
    for (const a of actions) counts.set(a.module, (counts.get(a.module) ?? 0) + 1);
    const lines = [...counts].map(([id, n]) => `- ${id} (${MODULES.find((m) => m.id === id)?.label ?? id}) : ${n} actions`);
    return `Modules où tu peux agir — redemande avec un module pour voir ses actions :\n${lines.join("\n")}`;
  }
  const list = actions.filter((a) => a.module === only);
  if (!list.length) return `Aucune action ouverte dans « ${only} ».`;
  return list.map((a) => `- ${a.name} (${POLICY_LABELS[a.policy]}) : ${a.summary}`).join("\n");
}

export async function assistantDescribe(pool: Pool, name: string): Promise<AssistantActOutcome> {
  const { actions } = await catalog(pool);
  const action = actions.find((a) => a.name === name);
  if (!action) return { content: "Action inconnue ou interdite à l'assistant. Voir `actions_disponibles`.", isError: true };
  return {
    content: `${action.name} — ${action.summary} (${POLICY_LABELS[action.policy]})\nEntrée (schéma JSON) :\n${JSON.stringify(actionInputSchema(name as ActionName))}`,
  };
}

/**
 * Fait une action pour Alex, ou la lui propose. La politique est relue ici
 * pour savoir s'il faut proposer, puis `runAction` décide à nouveau sur ce
 * qu'il relit lui-même.
 */
export async function assistantAct(
  pool: Pool,
  request: { action: string; input: unknown; source: "assistant" | "siri"; conversationId: string },
  keyring?: Keyring,
): Promise<AssistantActOutcome> {
  const { grant } = await catalog(pool);
  if (!isActionName(request.action)) return { content: "Action inconnue. Voir `actions_disponibles`.", isError: true };
  const action = getAction(request.action);
  const policy = effectivePolicy(action.agents, grant.overrides[request.action]);
  if (policy === "forbidden")
    return { content: `Refusé : ${request.action} est interdit à l'assistant. Alex le fait lui-même.`, isError: true };
  const parsed = action.input.safeParse(request.input);
  if (!parsed.success) {
    return { content: `Paramètres invalides : ${parsed.error.issues[0]?.message ?? "entrée"}. Voir \`decrire_action\`.`, isError: true };
  }
  if (policy === "validation") {
    const proposal = await createProposal(
      pool,
      {
        kind: "agent_action",
        payload: { agentId: ASSISTANT_AGENT, action: request.action, input: request.input },
        source: request.source,
        conversationId: request.conversationId,
      },
      "ai",
      { notify: request.source === "siri" },
    );
    return { content: `Pas fait : proposé à Alex, qui doit le valider. Proposition : « ${proposal.summary} ».`, proposal };
  }
  const result = await runAction(
    pool,
    { kind: "agent", agentId: ASSISTANT_AGENT },
    request.action,
    request.input,
    {},
    {
      keyring: keyring ? () => keyring : undefined,
    },
  );
  const id = resultId(result);
  return { content: `Fait${id ? ` (identifiant ${id})` : ""}.` };
}

/** Les paramètres des trois outils, lus sans faire confiance au modèle. */
export const actToolInput = {
  actions: z.object({ module: z.string().max(40).nullish() }),
  describe: z.object({ action: z.string().max(80) }),
  act: z.object({ action: z.string().max(80), entree: z.record(z.string(), z.unknown()).default({}) }),
};
