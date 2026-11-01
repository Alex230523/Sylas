import { z } from "zod";

/**
 * Catalogue des événements du journal (ADR 0005).
 *
 * Chaque type d'événement a un schéma Zod pour sa charge utile : on ne peut
 * pas écrire un événement mal formé, et les consommateurs (notifications,
 * automatisations du lot 2) savent exactement ce qu'ils lisent.
 *
 * Nommer un nouveau type `domaine.verbe_au_passe` et l'ajouter ici. Ne jamais
 * changer le sens d'un type existant : en créer un nouveau (les anciens
 * événements restent dans le journal pour toujours).
 *
 * Une charge utile décrit CE QUI S'EST PASSÉ, jamais le contenu : pas de titre,
 * de corps de mail ni de donnée de santé. Le journal garde les événements
 * pour toujours ; le titre d'un élément se lit dans `items` par jointure et
 * disparaît avec lui.
 */
const id = z.string().min(1);

export const EVENT_SCHEMAS = {
  "item.created": z.object({ kind: z.string(), source: z.string() }),
  "item.updated": z.object({ fields: z.array(z.string()) }),
  "item.archived": z.object({}),
  "link.created": z.object({ linkId: id, fromItemId: id, toItemId: id, relation: z.string() }),
  "link.deleted": z.object({ linkId: id, fromItemId: id, toItemId: id, relation: z.string() }),
  "connector.sync_succeeded": z.object({
    connectorId: id,
    created: z.number().int().nonnegative(),
    updated: z.number().int().nonnegative(),
    durationMs: z.number().int().nonnegative(),
  }),
  "connector.sync_failed": z.object({ connectorId: id, error: z.string(), consecutiveFailures: z.number().int() }),
  "system.check_changed": z.object({
    check: z.string(),
    from: z.enum(["ok", "warning", "critical", "unknown"]),
    to: z.enum(["ok", "warning", "critical", "unknown"]),
    message: z.string(),
  }),
  "module.toggled": z.object({ moduleId: id, enabled: z.boolean() }),
  "notification.created": z.object({
    notificationId: id,
    level: z.enum(["info", "success", "warning", "critical"]),
  }),
} as const;

export type EventType = keyof typeof EVENT_SCHEMAS;
export type EventPayload<T extends EventType> = z.infer<(typeof EVENT_SCHEMAS)[T]>;

/** Libellés lisibles du journal dans l'interface. */
export const EVENT_LABELS: Record<EventType, string> = {
  "item.created": "Élément créé",
  "item.updated": "Élément modifié",
  "item.archived": "Élément archivé",
  "link.created": "Lien ajouté",
  "link.deleted": "Lien retiré",
  "connector.sync_succeeded": "Synchronisation réussie",
  "connector.sync_failed": "Synchronisation en échec",
  "system.check_changed": "Santé du système",
  "module.toggled": "Module activé ou coupé",
  "notification.created": "Notification",
};

export function isEventType(value: string): value is EventType {
  return Object.hasOwn(EVENT_SCHEMAS, value);
}
