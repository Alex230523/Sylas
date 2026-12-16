import { audit } from "../lib/audit/audit";
import { withTransaction, type Queryable } from "../lib/db";
import { AppError } from "../lib/errors";
import { actorOf, authorize, type ActionContext, type ActionDefinition, type ActionServices, type Principal } from "./action";
import { getAction, type ActionName, type ActionOf } from "./registry";

type Meta = ActionContext["meta"];

/**
 * Exécute une action pour quelqu'un (ADR 0045) :
 * 1. l'entrée est validée par le schéma de l'action (une erreur de saisie
 *    répond « INVALID_INPUT », sans rien écrire) ;
 * 2. l'autorisation est décidée par la règle commune ; un refus est inscrit
 *    au journal d'audit, HORS de toute transaction, pour qu'il reste ;
 * 3. l'action s'exécute dans une seule transaction : ses écritures, ses
 *    événements et son audit réussissent ou échouent ensemble.
 * Appelée avec un client de transaction, elle s'exécute dans celle de l'appelant.
 * `services` prête ce que la base ne donne pas (le trousseau de chiffrement).
 */
export async function runAction<N extends ActionName>(
  db: Queryable,
  principal: Principal,
  name: N,
  rawInput: unknown,
  meta: Meta = {},
  services: ActionServices = {},
): Promise<Awaited<ReturnType<ActionOf<N>["run"]>>> {
  const action = getAction(name) as ActionDefinition;
  const input = action.input.parse(rawInput);
  const decision = authorize(principal, action);
  if (!decision.allowed) {
    await audit(db, {
      actor: principal.kind === "member" ? "system" : actorOf(principal),
      action: "action.denied",
      details: { action: action.name, principal: principal.kind, reason: decision.reason },
      ...meta,
    });
    throw new AppError("FORBIDDEN", decision.reason);
  }
  return withTransaction(db, (client) => action.run({ db: client, actor: actorOf(principal), principal, meta, services }, input)) as never;
}
