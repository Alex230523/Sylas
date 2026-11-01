import { AppError } from "../errors";
import { withTransaction, type Queryable } from "../db";
import { audit, type Actor } from "../audit/audit";
import { emitEvent } from "../events/events";
import { findModule, isAvailable, MODULES, type ModuleDefinition } from "./registry";

/**
 * Interrupteur par module : un module qui a passé sa recette peut être coupé
 * sans rien casser (il disparaît du menu et ses tâches de fond s'arrêtent).
 * Un module « à venir » ne peut pas être activé : il n'a pas encore de code.
 */
export type ModuleState = ModuleDefinition & { enabled: boolean };

export function resolveModules(
  rows: { module_id: string; enabled: boolean }[],
  catalog: readonly ModuleDefinition[] = MODULES,
): ModuleState[] {
  const chosen = new Map(rows.map((r) => [r.module_id, r.enabled]));
  return catalog.map((m) => ({
    ...m,
    enabled: isAvailable(m) && (!m.toggleable || (chosen.get(m.id) ?? true)),
  }));
}

export async function listModules(db: Queryable): Promise<ModuleState[]> {
  const result = await db.query<{ module_id: string; enabled: boolean }>(`SELECT module_id, enabled FROM module_settings`);
  return resolveModules(result.rows);
}

export async function isModuleEnabled(db: Queryable, id: string): Promise<boolean> {
  return (await listModules(db)).find((m) => m.id === id)?.enabled ?? false;
}

export async function setModuleEnabled(
  db: Queryable,
  id: string,
  enabled: boolean,
  actor: Actor,
  catalog: readonly ModuleDefinition[] = MODULES,
): Promise<void> {
  const definition = catalog.find((m) => m.id === id) ?? findModule(id);
  if (!definition) throw new AppError("NOT_FOUND");
  if (!definition.toggleable) throw new AppError("FORBIDDEN", "ce module ne se coupe pas");
  if (!isAvailable(definition)) throw new AppError("CONFLICT", "ce module n'est pas encore livré");
  await withTransaction(db, async (client) => {
    await client.query(
      `INSERT INTO module_settings (module_id, enabled) VALUES ($1, $2)
       ON CONFLICT (module_id) DO UPDATE SET enabled = EXCLUDED.enabled`,
      [id, enabled],
    );
    await emitEvent(client, { type: "module.toggled", actor, payload: { moduleId: id, enabled } });
    await audit(client, { actor, action: "settings.module_toggled", target: id, details: { enabled } });
  });
}
