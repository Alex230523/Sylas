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
export type Actor = "owner" | "system" | "worker" | "ai" | `connector:${string}` | `automation:${string}` | `member:${string}`;

export const actorSchema = z
  .string()
  .regex(/^(owner|system|worker|ai|(connector|automation):[a-z0-9_-]+|member:[A-Za-z0-9_-]+)$/, "auteur invalide") as z.ZodType<Actor>;

/**
 * Actions connues. Ajouter ici toute nouvelle action, avec un nom
 * `domaine.verbe_au_passe` : la liste sert de documentation vivante.
 */
export const AUDIT_ACTIONS = [
  "auth.owner_created",
  "auth.password_verified",
  "auth.session_created",
  "auth.recovery_used",
  "auth.member_created",
  "members.invited",
  "agents.created",
  "agents.updated",
  "agents.revoked",
  "agents.policy_set",
  "agents.paused",
  "agents.resumed",
  "members.invitation_revoked",
  "members.removed",
  "members.spaces_updated",
  "members.calendar_shared",
  "members.streameo_profile_assigned",
  "members.trip_shared",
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
  "calendar.place_archived",
  "calendar.commute_removed",
  "calendar.routes_connected",
  "calendar.routes_disconnected",
  "calendar.calendar_updated",
  "calendar.change_retried",
  "calendar.conflict_resolved",
  "imports.notion_applied",
  // Lot 2 · IA (chaque appel à Claude est audité, sans contenu : ADR 0017)
  "ai.called",
  "ai.key_updated",
  "ai.settings_updated",
  "ai.proposal_accepted",
  "ai.proposal_rejected",
  // Lot 2 · Mails
  "mail.oauth_app_saved",
  "mail.account_connected",
  "slack.connected",
  "mail.account_updated",
  "mail.account_disconnected",
  "mail.reply_queued",
  "mail.composition_queued",
  "messages.send_queued",
  // Rattrapage demandé à la relève du Mac : le nombre d'heures, rien d'autre.
  "messages.catchup_requested",
  "mail.archive_requested",
  "mail.trash_requested",
  "mail.spam_requested",
  "mail.sender_blocked",
  "mail.sender_unblocked",
  "mail.unsubscribe_started",
  "mail.rule_applied",
  "mail.rule_removed",
  "mail.sender_context_linked",
  "mail.sender_context_unlinked",
  "mail.triage_corrected",
  "mail.old_mails_cleaned",
  "mail.old_mails_restored",
  // Lot 2 · Centre d'automatisations
  "automations.rule_toggled",
  "automations.rule_saved",
  "automations.rule_deleted",
  "automations.rule_tested",
  // Lot 2 · Méga hub
  "hub.app_connected",
  "hub.app_updated",
  "hub.task_close_requested",
  "hub.github_connected",
  // Lot 3 · CRM (contacts iCloud dans les deux sens, ADR 0023)
  "crm.account_connected",
  "crm.address_book_updated",
  "crm.change_retried",
  "crm.person_deleted",
  "crm.private_changed",
  "crm.bank_revealed",
  "crm.person_merged",
  "crm.merge_undone",
  "crm.exported",
  "crm.imported",
  "crm.import_undone",
  // Lot 3 · Santé : chaque ouverture du dossier (sans contenu, ADR 0024)
  "health.record_viewed",
  "health.record_deleted",
  "health.genome_uploaded",
  "health.genome_deleted",
  // ADR 0061 · Rapport de suivi sorti en fichier (période et format, jamais une valeur)
  "health.report_exported",
  // Lot B · Import d'un fichier de mesures (nombres de lignes, jamais une valeur ni un nom de fichier)
  "health.file_imported",
  // Lot 3 · Documents (coffre chiffré et Paperless-ngx, ADR 0025)
  "documents.vault_uploaded",
  "documents.vault_downloaded",
  "documents.vault_deleted",
  // Zone « Déposer » (17 décembre 2026) : un document lu par Claude (catégorie et nombre de pages, jamais le contenu).
  "documents.read_by_ai",
  "documents.coverage_analyzed",
  "documents.coverage_deleted",
  "documents.coverage_activated",
  "documents.claim_deleted",
  "documents.paperless_connected",
  "documents.import_requested",
  "documents.import_retried",
  // Lot 4 · Finances (Actual Budget, ADR 0026 ; classement par Claude, ADR 0027)
  "finances.budget_followed",
  "finances.budget_updated",
  "finances.password_updated",
  "finances.consent_updated",
  "finances.settings_changed",
  "finances.advance_marked",
  // Biens immobiliers (ADR 0068) : le retrait d'un bien, sans adresse ni montant.
  "finances.property_removed",
  // Lot 5 · Sport (ADR 0028) : réglages, plan, matériel, Strava ; jamais une mesure de santé.
  "sport.settings_changed",
  // Conseil sport par IA (ADR 0079) : qu'un conseil a été demandé et à quel fournisseur ; jamais son texte.
  "sport.ai_advice_generated",
  "sport.ai_advice_cleared",
  // Historique du conseiller : qu'il a été effacé, jamais ce qu'il contenait.
  "sport.advice_history_cleared",
  "sport.routine_created",
  "sport.routine_updated",
  "sport.routine_archived",
  "sport.routine_moved",
  "sport.routine_duplicated",
  "sport.routine_exercises_saved",
  "sport.exercise_created",
  "sport.exercise_updated",
  "sport.exercise_archived",
  "sport.run_template_created",
  "sport.run_template_updated",
  "sport.run_template_archived",
  "sport.session_planned",
  "sport.week_planned",
  "sport.session_cancelled",
  "sport.session_moved",
  "sport.skill_created",
  "sport.skill_updated",
  "sport.skill_archived",
  "sport.equipment_saved",
  "sport.equipment_retired",
  "sport.maintenance_saved",
  "sport.strava_app_saved",
  "sport.strava_connected",
  "sport.strava_disconnected",
  "sport.garmin_connected",
  // Lot 5 · Journal et habitudes (ADR 0029) : jamais le texte ni le nom d'une habitude.
  "journal.habit_saved",
  "journal.habit_archived",
  // Lot 6 · Voyages et Immich (ADR 0030) : jamais un lieu ni une clé d'API.
  "travel.trip_removed",
  "travel.place_removed",
  "travel.place_merged",
  "travel.import_applied",
  "travel.import_undone",
  "travel.companion_removed",
  "travel.exported",
  "travel.deposit_dismissed",
  "travel.train_route_removed",
  "photos.immich_connected",
  "photos.immich_disconnected",
  // Lot 6 · Hall of Fame (ADR 0031)
  "hof.ticket_removed",
  "hof.trophy_removed",
  // Lot 7 · Notes et Homestead (ADR 0032, 0033) : jamais un texte ni un prix.
  "notes.note_removed",
  "notes.quote_removed",
  "homestead.space_removed",
  "homestead.element_removed",
  "homestead.plant_removed",
  "homestead.listing_removed",
  "homestead.criteria_saved",
  "homestead.part_removed",
  "homestead.find_removed",
  "homestead.maintenance_removed",
  // Lot 8 · Inventaire (ADR 0034).
  "inventory.book_removed",
  "inventory.object_removed",
  "inventory.wish_removed",
  "inventory.consumable_removed",
  "inventory.object_read_by_ai",
  "inventory.wishlist_link_created",
  "inventory.wishlist_link_revoked",
  "inventory.wishlist_claims_reset",
  // Lot 9 · Maison connectée et Streameo (ADR 0035).
  "home.connected",
  "home.disconnected",
  "home.settings_saved",
  "home.sensor_history_erased",
  "home.away_cancelled",
  "media.settings_saved",
  "media.watch_forgotten",
  // Lot 13 · Budget en euros (ADR 0044).
  "budget.settings_updated",
  "budget.fixed_cost_changed",
  "ai.prices_updated",
  "ai.provider_updated",
  "ai.route_updated",
  // Lot 15 · Couche d'actions : une demande refusée par la règle commune (qui, quelle action, pourquoi).
  "action.denied",
  // Lot 14B · Fenêtres des projets (défraiements, sponsors, subsides, versements).
  "business.allowance_cap_saved",
  "business.allowance_changed",
  "business.funding_changed",
  "business.payout_changed",
  "business.tax_param_changed",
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
