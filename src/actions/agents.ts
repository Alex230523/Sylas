import { z } from "zod";
import {
  agentInputSchema,
  agentPatchSchema,
  agentPolicyInputSchema,
  createAgent,
  revokeAgent,
  setAgentPolicy,
  setAgentsPaused,
  updateAgent,
} from "../domains/agents/agents";
import { AppError } from "../lib/errors";
import { defineAction } from "./action";

/**
 * Actions sur les agents (lot 17, ADR 0047 et 0050). Qui peut agir chez
 * Alex, et jusqu'où, ne se décide que par Alex lui-même : interdit à toute IA
 * (une IA ne se donne pas de droits), connexion récente exigée.
 */
const agents = { module: "socle", agents: "forbidden", recentAuth: true } as const;

export const createAgentAction = defineAction({
  ...agents,
  name: "agents.create",
  summary: "Créer un agent (jeton montré une seule fois)",
  effect: "create",
  input: agentInputSchema,
  run: ({ db, actor, meta }, input) => createAgent(db, input, actor, meta),
});

export const updateAgentAction = defineAction({
  ...agents,
  name: "agents.update",
  summary: "Changer les modules, le débit ou la durée d'un agent",
  effect: "update",
  input: z.object({ id: z.uuid(), patch: agentPatchSchema }),
  run: ({ db, actor, meta }, input) => updateAgent(db, input.id, input.patch, actor, meta),
});

export const revokeAgentAction = defineAction({
  ...agents,
  name: "agents.revoke",
  summary: "Révoquer un agent (son jeton ne vaut plus rien)",
  effect: "delete",
  input: z.object({ id: z.uuid() }),
  run: ({ db, actor, meta }, input) => revokeAgent(db, input.id, actor, meta),
});

export const setAgentPolicyAction = defineAction({
  ...agents,
  name: "agents.policy.set",
  summary: "Choisir la règle d'une action pour un agent",
  effect: "update",
  input: agentPolicyInputSchema,
  run: async ({ db, actor, meta }, input) => {
    // Le catalogue importe ce fichier : il se lit à l'exécution, pas au chargement.
    const { getAction, isActionName } = await import("./registry");
    if (!isActionName(input.action)) throw new AppError("INVALID_INPUT", "action inconnue");
    if (getAction(input.action).agents === "forbidden") {
      throw new AppError("INVALID_INPUT", "cette action est interdite aux agents, quel que soit l'agent");
    }
    return setAgentPolicy(db, input, actor, meta);
  },
});

export const pauseAgentsAction = defineAction({
  ...agents,
  name: "agents.pause",
  summary: "Arrêt général des agents, ou reprise",
  effect: "update",
  input: z.object({ paused: z.boolean() }),
  run: ({ db, actor, meta }, input) => setAgentsPaused(db, input.paused, actor, meta),
});
