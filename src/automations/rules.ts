import { z } from "zod";
import { MAIL_TYPES, MAIL_TYPE_LABELS } from "../domains/mail/message";

/**
 * Règles « quand… alors… » écrites par Alex dans le centre d'automatisations
 * (ADR 0020). Volontairement simples : un événement du journal, quelques
 * conditions, une action sûre (notification, tâche). Aucune action sortante
 * (mail, application) : celles-là passent par une proposition validée.
 * Fichier pur : schéma, correspondance, description en français.
 */
export const RULE_TRIGGERS = {
  "mail.triaged": { label: "un mail est trié", conditions: ["mailType", "minUrgency", "contextId"] },
  "task.completed": { label: "une tâche est faite", conditions: ["contextId"] },
  "parcel.updated": { label: "un colis change d'état", conditions: ["parcelStatus"] },
  "hub.request_received": { label: "une demande d'utilisateur arrive", conditions: ["app", "contextId"] },
  "calendar.change_conflicted": { label: "un changement d'agenda est en conflit", conditions: [] },
  "connector.sync_failed": { label: "une synchronisation échoue", conditions: [] },
} as const;

export type RuleTrigger = keyof typeof RULE_TRIGGERS;
export const RULE_TRIGGER_IDS = Object.keys(RULE_TRIGGERS) as [RuleTrigger, ...RuleTrigger[]];

const slug = z
  .string()
  .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/)
  .max(60);

export const ruleConditionsSchema = z
  .object({
    mailType: z.enum(MAIL_TYPES).optional(),
    minUrgency: z.number().int().min(1).max(4).optional(),
    contextId: slug.optional(),
    parcelStatus: z.enum(["ordered", "shipped", "delivered", "returned", "cancelled"]).optional(),
    app: slug.optional(),
  })
  .default({});

export const ruleActionSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("notify"),
    title: z.string().trim().min(1).max(200),
    /** Aussi sur l'iPhone. */
    push: z.boolean().default(false),
  }),
  z.object({
    type: z.literal("create_task"),
    /** « {titre} » est remplacé par le titre de l'élément concerné. */
    title: z.string().trim().min(1).max(300),
    contextId: slug.nullable().default(null),
    dueInDays: z.number().int().min(0).max(365).nullable().default(null),
    importance: z.number().int().min(1).max(4).default(2),
  }),
]);

export const ruleDefinitionSchema = z.object({
  trigger: z.object({ event: z.enum(RULE_TRIGGER_IDS) }),
  conditions: ruleConditionsSchema,
  action: ruleActionSchema,
});
export type RuleDefinition = z.infer<typeof ruleDefinitionSchema>;
export type RuleConditions = RuleDefinition["conditions"];

/** Ce que le moteur sait d'un événement pour évaluer les conditions. */
export type EventFacts = { type: string; payload: Record<string, unknown>; contextId: string | null };

export function ruleMatches(definition: RuleDefinition, event: EventFacts): boolean {
  if (definition.trigger.event !== event.type) return false;
  const c = definition.conditions;
  if (c.mailType && event.payload.type !== c.mailType) return false;
  if (c.minUrgency && !(typeof event.payload.urgency === "number" && event.payload.urgency >= c.minUrgency)) return false;
  if (c.parcelStatus && event.payload.status !== c.parcelStatus) return false;
  if (c.app && event.payload.app !== c.app) return false;
  if (c.contextId && event.contextId !== c.contextId) return false;
  return true;
}

/** Remplace {titre} (titre de l'élément concerné) dans le titre d'une tâche. */
export function renderTitle(template: string, itemTitle: string | null): string {
  return template.replaceAll("{titre}", itemTitle ?? "élément").slice(0, 500);
}

const URGENCY = ["", "basse", "normale", "haute", "critique"];
const PARCEL = { ordered: "commandé", shipped: "expédié", delivered: "livré", returned: "retourné", cancelled: "annulé" } as const;

/** Phrase lisible : « Quand un mail est trié (facture, urgence haute ou plus) → créer la tâche « Payer {titre} » dans 3 jours ». */
export function describeRule(definition: RuleDefinition, contextLabel?: (id: string) => string): string {
  const c = definition.conditions;
  const conditions = [
    c.mailType ? MAIL_TYPE_LABELS[c.mailType].toLowerCase() : null,
    c.minUrgency ? `urgence ${URGENCY[c.minUrgency]}${c.minUrgency < 4 ? " ou plus" : ""}` : null,
    c.parcelStatus ? PARCEL[c.parcelStatus] : null,
    c.app ? `app ${c.app}` : null,
    c.contextId ? `contexte ${contextLabel?.(c.contextId) ?? c.contextId}` : null,
  ].filter(Boolean);
  const when = `Quand ${RULE_TRIGGERS[definition.trigger.event].label}${conditions.length ? ` (${conditions.join(", ")})` : ""}`;
  const a = definition.action;
  const then =
    a.type === "notify"
      ? `me prévenir « ${a.title} »${a.push ? " sur l'iPhone" : ""}`
      : `créer la tâche « ${a.title} »${a.dueInDays === null ? "" : a.dueInDays === 0 ? " pour aujourd'hui" : ` pour dans ${a.dueInDays} jour${a.dueInDays > 1 ? "s" : ""}`}`;
  return `${when} → ${then}`;
}
