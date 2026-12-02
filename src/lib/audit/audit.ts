import { z } from "zod";
import type { Queryable } from "../db";

/**
 * Journal d'audit : qui a fait quoi, quand, d'où (ADR 0005).
 *
 * Toute action sensible y laisse une trace : connexion, réglage de sécurité,
 * activation d'un module, synchronisation demandée, et plus tard chaque appel
 * à Claude et chaque action envoyée hors de SYLAS (mail, paiement…). La table
 * est en ajout seul : PostgreSQL refuse UPDATE, DELETE et TRUNCATE.
 *
 * Ne JAMAIS y écrire de secret (mot de passe, jeton, IBAN, contenu de santé) :
 * `details` décrit l'action, pas les données.
 */

/** Auteur d'une action ou d'un événement. */
export type Actor = "owner" | "system" | "worker" | "ai" | `connector:${string}` | `automation:${string}`;

export const actorSchema = z
  .string()
  .regex(/^(owner|system|worker|ai|(connector|automation):[a-z0-9_-]+)$/, "auteur invalide") as z.ZodType<Actor>;

/**
 * Actions connues. Ajouter ici toute nouvelle action, avec un nom
 * `domaine.verbe_au_passe` : la liste sert de documentation vivante.
 */
export const AUDIT_ACTIONS = [
  "auth.owner_created",
  "auth.password_verified",
  "auth.session_created",
  "auth.recovery_used",
  "settings.module_toggled",
  "settings.context_created",
  "settings.context_updated",
  "items.link_created",
  "items.link_deleted",
  "connectors.sync_requested",
  "connectors.toggled",
  "notifications.push_subscribed",
  "notifications.push_unsubscribed",
  "notifications.push_tested",
  "tasks.capture_token_created",
  "tasks.capture_token_revoked",
  "calendar.account_connected",
  "calendar.calendar_updated",
  "calendar.change_retried",
  "imports.notion_applied",
] as const;

export type AuditAction = (typeof AUDIT_ACTIONS)[number];

export type AuditEntry = {
  actor: Actor;
  action: AuditAction;
  target?: string | null;
  details?: Record<string, unknown>;
  ipAddress?: string | null;
  userAgent?: string | null;
};

export async function audit(db: Queryable, entry: AuditEntry): Promise<void> {
  await db.query(
    `INSERT INTO audit_log (actor, action, target, details, ip_address, user_agent)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [
      entry.actor,
      entry.action,
      entry.target ?? null,
      JSON.stringify(entry.details ?? {}),
      entry.ipAddress ?? null,
      entry.userAgent ? entry.userAgent.slice(0, 300) : null,
    ],
  );
}

export type AuditRow = {
  id: string;
  at: Date;
  actor: string;
  action: string;
  target: string | null;
  details: Record<string, unknown>;
  ip_address: string | null;
  user_agent: string | null;
};

/** Entrées les plus récentes d'abord ; `beforeId` pour la page suivante. */
export async function listAudit(db: Queryable, options: { limit?: number; beforeId?: string } = {}): Promise<AuditRow[]> {
  const limit = Math.min(Math.max(options.limit ?? 50, 1), 200);
  const result = await db.query<AuditRow>(
    `SELECT id::text, at, actor, action, target, details, ip_address, user_agent
       FROM audit_log
      WHERE ($1::bigint IS NULL OR id < $1::bigint)
      ORDER BY audit_log.id DESC
      LIMIT $2`,
    [options.beforeId ?? null, limit],
  );
  return result.rows;
}
