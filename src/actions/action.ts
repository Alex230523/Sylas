import type { z } from "zod";
import type { Actor } from "../lib/audit/audit";
import type { Keyring } from "../lib/crypto/field-encryption";
import type { PoolClient } from "../lib/db";

/**
 * La couche d'actions (ADR 0045, lot 15) : toute écriture passe par une
 * action nommée, avec son schéma, sa règle d'autorisation, et une seule
 * transaction. Les routes, les Raccourcis, l'assistant, les agents et le
 * worker l'appellent ; aucun ne touche les tables autrement (règle ESLint).
 *
 * Ce fichier ne dépend que du socle : il décrit qui agit (`Principal`), ce
 * qu'une action déclare, et la règle commune `authorize`.
 */

/** Une porte des Raccourcis : son jeton ne permet que les actions de sa portée. */
export const TOKEN_SCOPES = ["capture", "homestead"] as const;
export type TokenScope = (typeof TOKEN_SCOPES)[number];

/**
 * Qui demande l'action.
 * - `owner` : Alex, avec sa session (et son second facteur).
 * - `token` : un Raccourci iOS, avec un jeton d'une portée précise (ADR 0015).
 * - `member` : un proche invité. Les espaces partagés arrivent au lot 16 :
 *   d'ici là, un membre ne peut rien écrire.
 * - `agent` : une IA qui agit (assistant, agents du lot 17), soumise à la
 *   matrice d'autonomie (ADR 0050).
 * - `system` : le worker, une automatisation, un connecteur — du code de
 *   SYLAS lui-même, jamais une requête venue de dehors.
 */
export type Principal =
  | { kind: "owner" }
  | { kind: "token"; scope: TokenScope; tokenId: string }
  | { kind: "member"; userId: string }
  | { kind: "agent"; agentId: string }
  | { kind: "system"; actor: Actor };

/** ADR 0050 : ce qu'une IA peut faire seule, ce qui demande la validation d'Alex, ce qui lui est interdit. */
export type AgentPolicy = "autonomous" | "validation" | "forbidden";

/**
 * Ce que la porte prête à l'action en plus de la base. Le trousseau est
 * passé par une fonction : il n'est lu que par les actions qui chiffrent.
 */
export type ActionServices = { keyring?: () => Keyring };

export type ActionContext = {
  /** Le client de LA transaction de l'action : tout ce que fait `run` réussit ou échoue ensemble. */
  db: PoolClient;
  /** L'acteur écrit dans les événements et l'audit (« owner », « ai », « worker »…). */
  actor: Actor;
  principal: Principal;
  meta: { ipAddress?: string | null; userAgent?: string | null };
  services: ActionServices;
};

export type ActionDefinition<S extends z.ZodType = z.ZodType, R = unknown> = {
  /** `module.verbe` en anglais (`tasks.create`) : stable, lisible dans l'audit. */
  name: string;
  /** Le module de SYLAS concerné (identifiant du catalogue des modules). */
  module: string;
  /** Ce que l'action fait, en français, pour l'écran des droits et l'audit. */
  summary: string;
  effect: "create" | "update" | "delete";
  input: S;
  agents: AgentPolicy;
  /** Les portées de jeton qui peuvent l'appeler ; aucune par défaut. */
  tokenScopes?: readonly TokenScope[];
  /**
   * Alex doit s'être connecté il y a peu (zone protégée : santé, secrets).
   * La porte d'une session le vérifie avant de lire la demande.
   */
  recentAuth?: boolean;
  run: (ctx: ActionContext, input: z.output<S>) => Promise<R>;
};

/** Déclare une action ; le type de son entrée suit le schéma. */
export function defineAction<S extends z.ZodType, R>(definition: ActionDefinition<S, R>): ActionDefinition<S, R> {
  return definition;
}

export type Authorization = { allowed: true } | { allowed: false; reason: string };

/**
 * La règle commune, écrite une seule fois (ADR 0045) : les tests
 * d'autorisation se font ici, pas porte par porte.
 */
export function authorize(principal: Principal, action: Pick<ActionDefinition, "name" | "agents" | "tokenScopes">): Authorization {
  switch (principal.kind) {
    case "owner":
    case "system":
      return { allowed: true };
    case "token":
      return action.tokenScopes?.includes(principal.scope)
        ? { allowed: true }
        : { allowed: false, reason: `le jeton « ${principal.scope} » ne permet pas ${action.name}` };
    case "member":
      // Lot 16 : les espaces partagés et leurs droits. D'ici là, rien.
      return { allowed: false, reason: "les proches n'écrivent encore dans aucun espace" };
    case "agent":
      if (action.agents === "autonomous") return { allowed: true };
      return {
        allowed: false,
        reason: action.agents === "validation" ? `${action.name} demande la validation d'Alex` : `${action.name} est interdit aux agents`,
      };
  }
}

/** Le trousseau de chiffrement, pour une action qui écrit un champ chiffré. */
export function keyringOf(ctx: ActionContext): Keyring {
  const keyring = ctx.services.keyring?.();
  if (!keyring) throw new Error("cette action chiffre : la porte doit lui passer le trousseau");
  return keyring;
}

/** L'acteur inscrit dans les événements et l'audit, d'après qui agit. */
export function actorOf(principal: Principal): Actor {
  switch (principal.kind) {
    case "owner":
    case "token":
      // Un Raccourci agit au nom d'Alex, comme avant le lot 15 : son jeton est à lui.
      return "owner";
    case "agent":
      return "ai";
    case "member":
      // Inatteignable tant qu'`authorize` refuse tout aux membres ; le lot 16 leur donnera leur propre acteur.
      throw new Error("un membre n'a pas encore d'acteur dans le journal");
    case "system":
      return principal.actor;
  }
}
