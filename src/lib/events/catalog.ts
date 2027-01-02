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
// Sortes de parties et réseaux du plan 3D (miroir de src/domains/homestead/plan-format.ts, vérifié par un test).
export const PART_KINDS_FOR_EVENTS = [
  "building",
  "room",
  "outdoor_room",
  "kiosk",
  "pergola",
  "terrace",
  "path",
  "garden_bed",
  "greenhouse",
  "orchard",
  "tree",
  "hedge",
  "coop",
  "pool",
  "pond",
  "fountain",
  "well",
  "tank",
  "water_treatment",
  "solar",
  "battery",
  "compost",
  "other",
  "furniture",
] as const;
export const NETWORKS_FOR_EVENTS = ["water", "power", "heat", "waste"] as const;
const count = z.number().int().nonnegative();
const taskStatus = z.enum(["inbox", "todo", "in_progress", "waiting", "someday", "done", "cancelled"]);
const calendarOperation = z.enum(["create", "update", "delete"]);
const mailFolder = z.enum(["inbox", "sent", "archive", "drafts", "spam", "trash", "other"]);
const mailType = z.enum(["action", "info", "facture", "billet", "commande", "newsletter"]);
const parcelStatus = z.enum(["ordered", "shipped", "delivered", "returned", "cancelled"]);
const proposalSource = z.enum(["assistant", "siri", "automation", "agent"]);
const ticketCategory = z.enum([
  "cinema",
  "concert",
  "theatre",
  "show",
  "sport",
  "festival",
  "museum",
  "restaurant",
  "flight",
  "train",
  "bus",
  "boat",
  "hotel",
  "rental",
  "other",
]);
const allowanceKind = z.enum(["volunteer_coach", "volunteer", "social_worker"]);
const trophyCategory = z.enum(["sport", "voyage", "culture", "bucket", "objectif", "vie"]);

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
  // Lot 1 · Tâches
  "task.status_changed": z.object({ from: taskStatus, to: taskStatus }),
  "task.completed": z.object({ recurring: z.boolean(), nextTaskId: id.nullable() }),
  "task.captured": z.object({ via: z.enum(["shortcut", "quick-add"]) }),
  // Veille légale (ADR 0084) : un passage du contrôle de janvier ; des comptes, jamais un montant ni une source.
  "task.legal_review_recorded": z.object({ year: z.number().int(), proposals: count, pending: count }),
  // Plan unique 24 · Concentration : une séance, jamais le titre de la tâche.
  "focus.started": z.object({ sessionId: id, taskId: id.nullable(), minutes: count }),
  "focus.changed": z.object({ sessionId: id, change: z.enum(["paused", "resumed", "extended"]) }),
  "focus.ended": z.object({ sessionId: id, outcome: z.enum(["done", "stopped", "replaced"]), focusedMinutes: count }),
  // Lot 1 · Agenda (boîte d'envoi vers Apple Calendar, ADR 0014)
  "calendar.change_queued": z.object({ operation: calendarOperation }),
  // Périodes de flow (17 décembre 2026) : ni titre ni horaire dans les charges.
  "flow.block_changed": z.object({ change: z.enum(["created", "updated", "archived"]), days: count }),
  "flow.task_assigned": z.object({}),
  "flow.task_removed": z.object({}),
  "calendar.change_pushed": z.object({ operation: calendarOperation }),
  "calendar.change_conflicted": z.object({
    operation: calendarOperation,
    reason: z.enum(["modified_remotely", "deleted_remotely", "read_only"]),
  }),
  "calendar.change_failed": z.object({ operation: calendarOperation, attempts: z.number().int().nonnegative() }),
  // 17/12/2026 : un rendez-vous « Perso » rangé dans Couple, Famille ou Amis d'après le carnet (jamais un nom).
  // Plan unique 03 : « manual » = la casquette choisie par Alex sur la fiche (null : sans casquette).
  "calendar.event_classified": z.object({ contextId: id.nullable(), via: z.enum(["invite", "name", "manual"]) }),
  "calendar.event_habit_linked": z.object({ linked: z.boolean() }),
  // Changer un bloc de nature (automations/event-task.ts) : l'événement, et la tâche née de lui ou archivée pour lui.
  "calendar.event_became_task": z.object({ taskId: id }),
  "calendar.task_became_event": z.object({ taskId: id }),
  // Plan unique 15 : une paire de chevauchement acceptée ou réactivée (aucune clé ni aucun titre).
  "calendar.overlap_accepted": z.object({}),
  "calendar.overlap_reactivated": z.object({}),
  "calendar.overlap_suggestion_dismissed": z.object({}),
  // Trajets et lieux (ADR 0085) : ce qui change, jamais un nom, une adresse ni une heure.
  "calendar.place_changed": z.object({ placeId: id, action: z.enum(["created", "updated", "archived"]) }),
  "calendar.commute_changed": z.object({ commuteId: id, action: z.enum(["recorded", "mode_set", "removed"]) }),
  // Itinéraires Google (ADR 0086) : branché, débranché, un trajet estimé. Ni adresse ni durée.
  "calendar.routes_changed": z.object({ action: z.enum(["connected", "disconnected", "estimated"]) }),
  // Lot 1 · Automatisations du lot (modèles de préparation, échéances récurrentes)
  "automation.template_applied": z.object({ templateId: id, tasksCreated: z.number().int().nonnegative() }),
  "automation.deadline_task_created": z.object({ deadlineId: id, dueOn: z.string() }),
  "deadline.changed": z.object({ deadlineId: id, action: z.enum(["created", "updated", "deleted"]) }),
  "task_category.changed": z.object({ categoryId: id, action: z.enum(["created", "updated"]) }),
  "task_template.changed": z.object({ templateId: id, action: z.enum(["created", "updated", "enabled", "disabled", "deleted"]) }),
  // Lot 16 : les proches. Jamais de nom ni d'adresse, seulement ce qui s'est passé.
  "member.invited": z.object({ invitationId: id, spaces: z.number().int().min(0).max(7) }),
  "member.invitation_revoked": z.object({ invitationId: id }),
  "member.joined": z.object({ invitationId: id }),
  "member.removed": z.object({}),
  "member.spaces_changed": z.object({ spaces: z.number().int().min(0).max(7) }),
  // Lot 16, partie 2 : un proche demande un livre (le livre est l'élément de l'événement).
  "member.book_requested": z.object({ requestId: id }),
  "member.book_request_cancelled": z.object({ requestId: id }),
  "member.calendar_shared": z.object({ shared: z.boolean() }),
  "member.streameo_profile_assigned": z.object({ assigned: z.boolean() }),
  "member.trip_shared": z.object({ members: z.number().int().min(0).max(5) }),
  // Wishlist partagée : ni l'envie ni le proche dans la charge utile, c'est une surprise pour Alex.
  "member.wish_reserved": z.object({}),
  "member.wish_released": z.object({}),
  // Lot 1 · Import Notion (scripts/import-notion.ts)
  "import.notion_completed": z.object({
    projects: z.number().int().nonnegative(),
    tasks: z.number().int().nonnegative(),
    goals: z.number().int().nonnegative(),
    skipped: z.number().int().nonnegative(),
  }),
  // Lot 2 · Mails (ADR 0018) : jamais l'expéditeur, le sujet ni le corps.
  "mail.received": z.object({ connectorId: id, folder: mailFolder }),
  "mail.triaged": z.object({
    type: mailType,
    urgency: z.number().int().min(1).max(4),
    method: z.enum(["ai", "rules", "owner"]),
    needsReply: z.boolean(),
    hasDue: z.boolean(),
    // Le tri a repéré un colis, une demande d'utilisateur d'une app (règles « Colis et retours », « Demandes → tickets »).
    parcel: z.boolean(),
    appRequest: z.boolean(),
  }),
  "mail.reply_queued": z.object({ connectorId: id, aiGenerated: z.boolean() }),
  // followUp : « Suivre la réponse » était coché (règle « En attente de réponse »).
  "mail.sent": z.object({ connectorId: id, followUp: z.boolean() }),
  // Communication V7, étape 07 : rédaction d'un nouveau mail (des nombres, jamais un destinataire ni un texte).
  "mail.composition_saved": z.object({ blocks: count, buttons: count }),
  "mail.composition_queued": z.object({ connectorId: id }),
  "mail.composition_discarded": z.object({}),
  // 07B : réponse, réponse à tous ou transfert ouvert dans la fenêtre de rédaction.
  "mail.composition_started": z.object({ mode: z.enum(["reply", "reply_all", "forward"]) }),
  // 07B : une pièce jointe ou une image ajoutée, une pièce retirée (jamais un nom de fichier).
  "mail.composition_attached": z.object({ inline: z.boolean() }),
  "mail.composition_detached": z.object({}),
  // 07C : signatures (genre et portée, jamais le texte) ; restauration d'une version d'un brouillon.
  "mail.signature_saved": z.object({ kind: z.enum(["full", "short"]), project: z.boolean() }),
  "mail.signature_deleted": z.object({}),
  // 17C : une image de plus pour les signatures ; jamais laquelle.
  "mail.logo_added": z.object({}),
  // Étape 13A : un profil de style relevé ou changé ; jamais le projet, la relation ni les préférences.
  "writing.style_changed": z.object({ change: z.enum(["learned", "edited", "suspended", "resumed", "deleted"]) }),
  "mail.composition_restored": z.object({}),
  "mail.send_failed": z.object({ connectorId: id, attempts: count }),
  "mail.archive_requested": z.object({ connectorId: id, automatic: z.boolean() }),
  // 17/12/2026 : un expéditeur relié à une casquette (jamais l'adresse elle-même).
  "mail.sender_context_changed": z.object({ change: z.enum(["linked", "unlinked"]), scope: z.enum(["address", "domain"]), mails: count }),
  // Lot 20 · LinkedIn : seulement des comptes, jamais un nom ni un lien.
  "crm.contacts_imported": z.object({ format: z.enum(["xlsx", "csv", "vcf"]), created: count, completed: count, skipped: count }),
  "crm.import_undone": z.object({ removed: count, kept: count }),
  // Fiches proposées (29/12/2026) : des nombres, jamais un nom ni une adresse.
  "crm.proposals_decided": z.object({ created: count, attached: count, dismissed: count }),
  "crm.linkedin_imported": z.object({ connections: count, linked: count, alreadyLinked: count, notInContacts: count, ambiguous: count }),
  // Lot 20 · Slack : des comptes, jamais un nom, un canal ni un message.
  "messages.shared_changed": z.object({ action: z.enum(["created", "deleted", "links"]) }),
  // Intégration du 19/12/2026 : la relève du Mac a changé d'état (des comptes, jamais un réseau ni un nom).
  "messages.relay_changed": z.object({ accounts: count, ok: count }),
  "messages.catchup_requested": z.object({ hours: count }),
  // Communication V7 (MSG2, MSG3) : un lot de conversations rangé ; réglage d'un fil. Des nombres, jamais un nom ni un texte.
  "messages.threads_ingested": z.object({ source: z.enum(["beeper", "slack"]), created: count, updated: count, attached: count }),
  // Logo d'une plateforme déposé ou retiré (29/12/2026) : le nom de la plateforme, jamais l'image.
  "messages.logo_changed": z.object({
    platform: z.enum(["whatsapp", "linkedin", "messenger", "instagram", "slack", "imessage", "telegram", "signal"]),
    removed: z.boolean(),
  }),
  "messages.thread_settings_changed": z.object({
    setting: z.enum([
      "excluded",
      "private",
      "purged",
      "links",
      "favorite",
      "pinned",
      "archived",
      "translate",
      "categories",
      "saved",
      "projects",
      "association",
      "handled",
      "muted",
    ]),
    value: z.boolean(),
  }),
  "messages.read_changed": z.object({ read: z.boolean(), origin: z.enum(["vue", "geste"]), toSource: z.boolean() }),
  "messages.read_reported": z.object({ marks: count }),
  // Étape 12A : une pièce demandée, reçue ou manquée ; jamais son nom ni sa conversation.
  "messages.media_changed": z.object({ status: z.enum(["pending", "ready", "failed"]), files: count }),
  // Étape 17B : un vocal transcrit ou non ; jamais son texte, sa langue ni sa conversation.
  "messages.transcript_changed": z.object({ status: z.enum(["asked", "ready", "empty", "failed"]) }),
  "messages.recap_seen": z.object({}),
  // Étape 12C : la réponse d'Alex à une promesse, un changement ou une décision ; jamais le texte, la personne ni la date.
  "engagements.changed": z.object({
    what: z.enum(["promesse", "changement", "decision", "rendez-vous"]),
    state: z.enum([
      "open",
      "done",
      "ignored",
      "tache",
      "applied",
      "proposition",
      "confirmee",
      "remplacee",
      "annulee",
      "aucune",
      "relue",
      "added",
    ]),
  }),
  // Communication V7, étape 09E : ce qui a été réglé, jamais la cible ni l'heure.
  "messages.alerts_changed": z.object({ part: z.enum(["content", "rule", "quiet", "gestures"]) }),
  // Communication V7, MSG9 : brouillon d'une réponse, état d'un envoi. Jamais un texte, un nom ni une conversation.
  "messages.draft_changed": z.object({ action: z.enum(["created", "deleted", "attached", "detached"]) }),
  "messages.send_changed": z.object({ status: z.enum(["pending", "sent", "failed", "cancelled", "reported"]) }),
  // Communication V7, étape 02 : identités et liens du carnet, participation, catégories. Jamais un nom ni une valeur.
  // Communication V7, étape 04 : favori, réglage de l'annuaire, liste de contacts ; export du carnet (nombre et format).
  "crm.directory_changed": z.object({ what: z.enum(["favorite", "settings", "list"]) }),
  "crm.exported": z.object({ format: z.enum(["csv", "xlsx", "vcf", "pdf"]), people: count }),
  "crm.identity_changed": z.object({
    entity: z.enum([
      "relation_type",
      "photo",
      "mention",
      "role",
      "link",
      "identity",
      "affiliation",
      "organization_project",
      "organization_link",
      "skill",
      "fact",
      "private",
    ]),
    action: z.enum(["created", "updated", "removed"]),
  }),
  "calendar.participation_changed": z.object({
    presence: z.enum(["unknown", "suggested", "onsite", "remote", "absent"]),
    met: z.enum(["unknown", "met", "not_met"]),
  }),
  "mail.categories_changed": z.object({ categories: count }),
  "mail.read_changed": z.object({ read: z.boolean(), origin: z.enum(["vue", "geste"]), mails: count, queued: count }),
  "mail.star_changed": z.object({ starred: z.boolean(), mails: count, queued: count }),
  "mail.managed": z.object({
    action: z.enum(["archive", "trash", "restore", "spam", "unspam", "read", "unread", "star", "unstar"]),
    mails: count,
    queued: count,
  }),
  "mail.undone": z.object({ operations: count }),
  // Étape 11A : la portée et des nombres, jamais l'adresse, le projet ni la catégorie.
  "mail.sender_block_changed": z.object({ blocked: z.boolean(), scope: z.enum(["address", "domain"]), mails: count }),
  "mail.important_suggestion_decided": z.object({ ignored: z.boolean() }),
  "mail.unsubscribe_started": z.object({ method: z.enum(["link", "mail"]) }),
  "mail.rule_changed": z.object({
    change: z.enum(["applied", "removed", "undone"]),
    scope: z.enum(["thread", "address", "domain"]),
    target: z.enum(["project", "category"]),
    mails: count,
  }),
  // Étape 10B : d'où et vers quoi, jamais le contenu ni le titre.
  "communication.transformed": z.object({
    from: z.enum(["mail", "message"]),
    to: z.enum(["task", "event", "note", "expense", "application", "contact", "document", "booking", "sponsor"]),
  }),
  // Vieux mails (27/12/2026) : la limite d'âge réglée, un ménage, son annulation. Des nombres, jamais un mail.
  "mail.old_mails_changed": z.object({ change: z.enum(["limit", "cleaned", "restored"]), days: count, mails: count }),
  // Étape 10A : ce qui change dans un suivi « en attente de réponse », jamais qui ni quoi.
  "mail.followup_changed": z.object({
    change: z.enum([
      "started",
      "sent_again",
      "partial",
      "auto",
      "failed",
      "closed",
      "reopened",
      "updated",
      "delay",
      "nudge_prepared",
      "elsewhere_closed",
      "elsewhere_partial",
      "elsewhere_unrelated",
      "elsewhere_later",
    ]),
  }),
  "mail.snoozed": z.object({ conversations: count, set: z.boolean() }),
  // Communication V7, étape 03 : ce qui a changé dans l'apparence, jamais une image ni une valeur.
  "appearance.changed": z.object({ what: z.enum(["settings", "reset", "panes", "wallpaper"]) }),
  "slack.waiting_synced": z.object({ waiting: count, answered: count }),
  "slack.waiting_changed": z.object({ action: z.enum(["dismissed", "task", "links"]) }),
  "parcel.updated": z.object({ status: parcelStatus }),
  // Plan unique 21 : une facture notée payée dans SYLAS (statut local : aucun virement, aucune transaction).
  "mail.bill_paid": z.object({}),
  // Lot 2 · IA et assistant (ADR 0017, 0019)
  "ai.proposal_created": z.object({ kind: id, source: proposalSource }),
  "ai.proposal_decided": z.object({ kind: id, decision: z.enum(["accepted", "rejected", "failed"]) }),
  "assistant.briefing_created": z.object({ kind: z.enum(["morning", "weekly_review", "newsletter_digest", "hub_weekly"]) }),
  // Plan unique 11 : une remarque de « SYLAS a remarqué » écartée pour la journée (son code, jamais son texte).
  "assistant.remark_dismissed": z.object({ remark: z.enum(["seance-allegee", "a-classer"]) }),
  // Lot 2 · Méga hub (ADR 0021)
  "hub.request_received": z.object({ app: id, origin: z.enum(["app", "mail"]) }),
  "hub.request_status_changed": z.object({ status: z.enum(["new", "open", "waiting", "closed"]) }),
  "hub.task_close_requested": z.object({ connectorId: id }),
  "hub.task_closed": z.object({ connectorId: id }),
  "hub.task_close_failed": z.object({ connectorId: id, attempts: count }),
  // Lot 2 · Centre d'automatisations (ADR 0020) : une règle d'Alex en échec.
  "automation.rule_failed": z.object({ ruleId: id }),
  // Lot 3 · CRM : boîte d'envoi vers les contacts iCloud (ADR 0023), échanges notés par Alex.
  "crm.contact_change_queued": z.object({ operation: calendarOperation }),
  "crm.contact_change_pushed": z.object({ operation: calendarOperation }),
  "crm.contact_change_conflicted": z.object({
    operation: calendarOperation,
    reason: z.enum(["modified_remotely", "deleted_remotely", "read_only"]),
  }),
  "crm.contact_change_failed": z.object({ operation: calendarOperation, attempts: count }),
  "crm.interaction_recorded": z.object({ kind: z.enum(["meeting", "call", "message", "note"]) }),
  // Communication V7, étape 06B : rencontres notées (jamais de nom, de lieu ni de note).
  "crm.encounter_recorded": z.object({ people: count, joined: z.boolean(), event: z.boolean() }),
  "crm.encounter_changed": z.object({ what: z.enum(["updated", "person_removed", "deleted"]) }),
  // Plan unique 35 : doublons et fusion avec accord (des nombres, jamais un nom ni une adresse).
  "crm.duplicate_decided": z.object({ decision: z.enum(["ignored", "postponed", "reset"]) }),
  // Communication V7, étape 08B : la file « À compléter » (le genre de question et la réponse, jamais la valeur).
  "crm.queue_decided": z.object({
    kind: z.enum(["met", "signature", "duplicate", "phone", "email", "name", "employer", "stale", "identity", "no_interaction", "mention"]),
    decision: z.enum(["confirmed", "corrected", "unknown", "later", "never", "auto"]),
    changes: count,
  }),
  "crm.field_change_undone": z.object({
    field: z.enum(["given_name", "family_name", "organization", "job_title", "emails", "phones", "association", "diploma", "move"]),
  }),
  // Communication V7, étape 10C : relations à entretenir, cadeaux, faits notés, rendez-vous préparés. Le geste seulement :
  // jamais qui, ni un montant, ni une valeur, ni un objectif.
  "crm.touch_changed": z.object({ action: z.enum(["activate", "snooze", "pause", "resume", "disable", "dismiss"]) }),
  "crm.gift_changed": z.object({ action: z.enum(["created", "updated", "removed", "status", "contribution", "expense", "lead"]) }),
  "crm.change_noted": z.object({ action: z.enum(["added", "dated"]) }),
  "calendar.meeting_prepared": z.object({ objective: z.enum(["set", "cleared"]) }),
  // Communication V7, étape 09B : la place d'une personne dans « Mon réseau » (jamais qui, ni où).
  "crm.network_changed": z.object({
    what: z.enum([
      "proximity_set",
      "proximity_reset",
      "group_importance",
      "suggestions",
      "arranged",
      "arrangement_reset",
      "question_answered",
      "main_group",
      "organization_shown",
    ]),
  }),
  "crm.person_merged": z.object({ remoteDelete: z.boolean(), interactions: count, relationships: count, links: count }),
  "crm.merge_undone": z.object({}),
  // Lot 3 · Santé (ADR 0024) : jamais un nom, une dose ni une heure de prise.
  "health.intake_recorded": z.object({ status: z.enum(["taken", "skipped"]), count: count }),
  // Fiche, génome et marqueurs suivis (décembre 2026) : la partie et le geste, jamais le contenu.
  "health.record_changed": z.object({
    part: z.enum(["profile", "genome", "marker", "emergency_contacts", "observation", "sleep_environment", "device", "today_tiles"]),
    action: z.enum(["created", "updated", "deleted"]),
  }),
  "shopping.list_changed": z.object({
    action: z.enum([
      "added",
      "checked",
      "unchecked",
      "removed",
      "cleared",
      // Listes par magasin (ADR 0080) : ce qui s'est passé, jamais un nom de liste.
      "moved",
      "list_created",
      "list_renamed",
      "list_removed",
      "list_linked",
      "list_ordered",
      "list_unlinked",
    ]),
    automatic: z.boolean(),
  }),
  // Lot 3 · Documents (ADR 0025)
  "document.import_queued": z.object({ source: z.enum(["mail_attachment", "capture"]), destination: z.enum(["vault", "paperless"]) }),
  "document.import_completed": z.object({ destination: z.enum(["vault", "paperless"]) }),
  "document.import_failed": z.object({ attempts: count }),
  // Zone « Déposer » (17 décembre 2026) : combien, jamais quoi.
  "document.read": z.object({ facts: count, tasks: count }),
  // Personne citée par un document, ajoutée aux contacts (29/12/2026) : créée ou déjà connue, jamais qui.
  "document.person_added": z.object({ created: z.boolean() }),
  // Plan unique 38 : un contrat de travail relevé au dépôt (état et nombre d'annexes citées, rien d'autre).
  "document.coverage_hint": z.object({ status: z.enum(["proposed", "duplicate", "accepted", "dismissed"]), annexes: count }),
  // Une demande de remboursement : son état, jamais le fait ni la garantie.
  "document.claim_changed": z.object({
    action: z.enum(["created", "status", "proof", "reminder_cancelled", "reminder_restored", "deleted"]),
    status: z.enum(["to_prepare", "sent", "info_requested", "reimbursed", "refused"]).nullable(),
    reminder: z.boolean(),
  }),
  // Plan unique 37 : un verbe et le nombre de champs à vérifier, jamais une valeur lue.
  "document.coverage_changed": z.object({
    action: z.enum(["analyzed", "manual", "updated", "confirmed", "linked", "unlinked", "end_applied", "deleted", "activated", "ended"]),
    toCheck: count,
  }),
  "drop.sorted": z.object({ items: count }),
  // Lot 17 : les agents. Jamais le jeton, ni les paramètres d'une demande.
  "agent.created": z.object({ client: z.string(), modules: count }),
  "agent.updated": z.object({ modules: count }),
  "agent.revoked": z.object({}),
  "agent.policy_changed": z.object({ policy: z.enum(["autonomous", "validation", "forbidden", "default"]) }),
  "agents.paused": z.object({ paused: z.boolean() }),
  // Lot 4 · Finances (ADR 0026, 0027) : jamais un montant, un bénéficiaire ni une catégorie.
  // « retry » : une écriture en échec relancée par Alex (plan unique 22).
  "finance.category_queued": z.object({ reason: z.enum(["alex", "claude", "undo", "retry"]) }),
  "finance.category_pushed": z.object({ reason: z.enum(["alex", "claude", "undo"]) }),
  "finance.category_conflicted": z.object({ reason: z.enum(["alex", "claude", "undo"]) }),
  "finance.category_failed": z.object({ attempts: count }),
  "finance.suggestion_made": z.object({ status: z.enum(["proposed", "applied", "failed"]) }),
  "finance.bank_sync_requested": z.object({ newTransactions: count, failed: z.boolean() }),
  "finance.advance_marked": z.object({ contextId: z.string().nullable() }),
  // Biens immobiliers (ADR 0068) : ce qui a changé, jamais une adresse, un nom ni un montant.
  "finance.property_changed": z.object({
    part: z.enum(["property", "lease", "charge", "loan", "issue", "movement", "rule"]),
    action: z.enum(["created", "updated", "removed"]),
    kind: z.enum(["appartement", "maison", "studio", "kot", "garage", "commerce", "terrain", "autre"]),
  }),
  // Lot 5 · Sport (ADR 0028) : jamais un nom de séance, une note ni une mesure de santé.
  "sport.workout_recorded": z.object({
    source: z.enum(["apple_health", "basic_fit", "manual", "strava_archive", "file"]),
    sport: z.string(),
    via: z.enum(["apple_health", "manual", "merge", "confirmation", "file"]),
  }),
  "sport.arrival_noted": z.object({ routine: z.boolean() }),
  // Passage de plus pendant la même visite (30/12/2026) : rien que le fait.
  "sport.checkin_noted": z.object({}),
  "sport.workout_dismissed": z.object({}),
  "sport.workout_changed": z.object({ fields: z.array(z.string()) }),
  "sport.health_received": z.object({ workouts: count, metrics: count, ignored: count }),
  "sport.goal_achieved": z.object({ kind: z.enum(["volume", "race"]) }),
  // Plan unique 43 : le temps confirmé reste dans l'objectif, jamais dans l'événement.
  "sport.goal_confirmed": z.object({}),
  "sport.medal_earned": z.object({ code: z.string() }),
  "sport.record_set": z.object({ kinds: z.array(z.string()) }),
  // skillId : ajouté au lot 6 (trophée « Compétence maîtrisée ») ; absent des événements plus anciens.
  "sport.skill_progressed": z.object({ step: count, steps: count, skillId: id.optional() }),
  "sport.maintenance_done": z.object({ automatic: z.boolean() }),
  // Section Trek (17 décembre 2026) : des nombres, jamais un lieu ni une trace.
  "sport.strava_archive_imported": z.object({ created: count, updated: count, merged: count, tracks: count }),
  // Importer des courses (29/12/2026) : ce qu'un fichier déposé a donné, jamais son nom ni un lieu.
  "sport.activity_file_imported": z.object({ outcome: z.enum(["created", "merged", "updated"]), sport: z.string(), track: z.boolean() }),
  "sport.trek_changed": z.object({ days: count }),
  "sport.advice_decided": z.object({
    source: z.enum(["rule", "ai"]),
    kind: z.enum(["text", "add", "move", "cancel", "load"]),
    decision: z.enum(["accepted", "refused"]),
  }),
  "sport.plan_changed": z.object({
    what: z.enum(["routine", "exercise", "run_template", "session"]),
    verb: z.enum(["created", "updated", "duplicated", "archived", "cancelled", "starred", "unstarred", "moved"]),
  }),
  // Lot 5 · Mesures d'Apple Santé (module Santé, ADR 0024) : des types de mesure et un nombre, jamais une valeur.
  "health.metrics_received": z.object({ count: count, kinds: z.array(z.string()) }),
  // ADR 0058 · Observations horodatées : des sortes et un nombre, jamais une valeur ni un appareil.
  "health.observations_received": z.object({ count: count, kinds: z.array(z.string()) }),
  // Lot 5 · Journal et habitudes (ADR 0029) : jamais le texte, l'humeur ni le nom d'une habitude.
  "journal.entry_written": z.object({ first: z.boolean() }),
  "journal.day_captured": z.object({ automatic: z.boolean() }),
  "habit.checked": z.object({ habitId: id, done: z.boolean(), source: z.enum(["alex", "auto"]) }),
  // Plan unique 23 : une mesure notée ou effacée — jamais sa valeur.
  "habit.measured": z.object({ habitId: id, cleared: z.boolean() }),
  "habit.changed": z.object({ habitId: id, action: z.enum(["created", "updated", "archived"]) }),
  // Lot 5 · Import du Habits Tracker de Notion (scripts/import-notion.ts --habitudes).
  "import.notion_habits_completed": z.object({ habits: count, checks: count, existing: count }),
  // Lot 6 · Voyages (ADR 0030) : jamais un lieu, un pays, une ville ni le texte du carnet (l'élément suffit).
  "travel.country_discovered": z.object({}),
  "travel.photos_read": z.object({ photos: count, places: count }),
  "travel.journal_drafted": z.object({ automatic: z.boolean() }),
  // Lot 20 · Trajets en train habituels : jamais une gare (l'identifiant du trajet suffit).
  "travel.train_route_changed": z.object({ routeId: id, action: z.enum(["added", "removed"]) }),
  "travel.home_station_changed": z.object({}),
  // Lot 20 · trajets Uber et Bolt : des comptes, jamais une ville ni une adresse.
  "travel.rides_imported": z.object({ rides: count, cities: count, newPlaces: count }),
  // Atlas · import Pin Traveler : des comptes, jamais un lieu, un pays ni une position.
  "travel.import_applied": z.object({ places: count, matched: count, updated: count, trips: count }),
  "travel.import_undone": z.object({ places: count, trips: count, restored: count, kept: count }),
  // Atlas · accompagnants et bilan annuel : jamais un nom ni un lieu (le voyage ou l'année suffit).
  "travel.companion_changed": z.object({ action: z.enum(["added", "removed"]) }),
  "travel.year_review_saved": z.object({ year: z.number().int() }),
  // Atlas · dossier surveillé : un nombre de fichiers et l'état, jamais un nom de fichier ni un lieu.
  "travel.import_deposited": z.object({ files: count, pending: z.boolean() }),
  "travel.watch_changed": z.object({ paused: z.boolean() }),
  // Atlas · rappels : la sorte de rappel, jamais un titre ni un nom.
  // Atlas · couleurs de la carte : un réglage d'affichage, aucun contenu.
  "travel.map_colors_changed": z.object({ reset: z.boolean() }),
  // Atlas · souhaits : qu'un souhait a bougé, jamais le lieu, le budget ni les envies notées.
  // Atlas · fusion de deux fiches d'un lieu : des nombres, jamais un nom.
  "travel.place_merged": z.object({ stops: count, tickets: count, mentions: count }),
  "travel.wish_saved": z.object({ created: z.boolean() }),
  // Liens et compagnons d'un souhait : quelle liste a bougé, jamais l'adresse ni la personne.
  "travel.wish_extras_changed": z.object({ list: z.enum(["links", "companions"]), action: z.enum(["added", "removed"]) }),
  "travel.wish_removed": z.object({}),
  "travel.wish_planned": z.object({ dated: z.boolean() }),
  "travel.reminder_sent": z.object({ kind: z.enum(["before_departure", "after_return", "to_confirm"]) }),
  // Lot 6 · Hall of Fame (ADR 0031) : jamais un titre, un lieu ni un prix.
  "hof.ticket_filed": z.object({ category: ticketCategory, source: z.enum(["manual", "mail"]) }),
  "hof.booking_read": z.object({ outcome: z.enum(["proposed", "not_booking", "failed"]) }),
  "hof.trophy_earned": z.object({ category: trophyCategory, automatic: z.boolean() }),
  "hof.bucket_checked": z.object({ done: z.boolean() }),
  "hof.goal_achieved": z.object({ metric: z.string() }),
  "hof.recap_computed": z.object({ year: z.number().int().min(2000).max(2100) }),
  // Objectifs de carrière (ADR 0076) : l'action et le cadre, jamais un titre, un projet ni un chiffre.
  "objective.career_changed": z.object({ action: z.enum(["created", "updated", "removed"]), frame: z.enum(["project", "job"]) }),
  // Objectifs de finance (ADR 0077) : l'action et la sorte, jamais un montant, un titre ni un compte.
  "objective.finance_changed": z.object({
    action: z.enum(["created", "updated", "removed"]),
    kind: z.enum(["savings", "down_payment", "net_worth", "budget"]),
  }),
  // Pilotage des objectifs (ADR 0078) : la sorte d'élément pour une prochaine action, le mois pour un bilan ; aucun texte.
  "objective.next_action_set": z.object({ kind: z.string() }),
  "objective.review_saved": z.object({ month: z.string() }),
  // Apprendre (ADR 0075) : ce qui a changé et la sorte, jamais un titre, une étape ni une note.
  "objective.learning_changed": z.object({
    part: z.enum(["goal", "step", "time", "task"]),
    action: z.enum(["created", "updated", "removed"]),
    kind: z.enum(["skill", "domain"]),
  }),
  "hof.idea_proposed": z.object({ source: z.enum(["claude", "sylas"]) }),
  // Lot 7 · Notes (ADR 0032) : des nombres, jamais le titre ni le texte d'une note ou d'un mémo.
  "note.saved": z.object({ created: z.boolean(), words: count, links: count }),
  "note.memo_received": z.object({}),
  "note.memo_summarized": z.object({ tasks: count }),
  // Lot 7 · Imports Notion des notes, citations et du Homestead.
  "import.notion_knowledge_completed": z.object({
    notes: count,
    quotes: count,
    spaces: count,
    elements: count,
    plants: count,
    existing: count,
  }),
  // Lot 7 · Homestead (ADR 0033) : jamais un nom, un lieu ni un prix.
  "homestead.space_changed": z.object({
    action: z.enum(["created", "updated"]),
    status: z.enum(["idea", "planning", "funding", "works", "done"]),
  }),
  "homestead.garden_reminded": z.object({ action: z.enum(["sow", "plant", "harvest"]), plants: count }),
  "homestead.listing_added": z.object({ source: z.enum(["manual", "mail", "notion"]) }),
  "homestead.listing_rated": z.object({ status: z.enum(["new", "to_visit", "favorite", "rejected"]) }),
  "homestead.alert_read": z.object({ listings: count }),
  // Lot 10 · Plan 3D du Homestead (ADR 0037) : jamais un nom de partie, une mesure ni un prix.
  "homestead.plan_changed": z.object({ what: z.enum(["terrain", "relief", "home"]) }),
  "homestead.part_changed": z.object({
    action: z.enum(["created", "updated", "archived", "restored", "level_added", "level_removed"]),
    kind: z.enum(PART_KINDS_FOR_EVENTS),
    // Lot 12 : la maison (« home » : le logement d'aujourd'hui).
    site: z.enum(["homestead", "home"]).optional(),
  }),
  "homestead.line_changed": z.object({ action: z.enum(["created", "updated", "removed"]), network: z.enum(NETWORKS_FOR_EVENTS) }),
  "homestead.flow_changed": z.object({ action: z.enum(["created", "updated", "removed"]), network: z.enum(NETWORKS_FOR_EVENTS) }),
  "homestead.maintenance_changed": z.object({ action: z.enum(["created", "updated", "removed", "done"]) }),
  "homestead.maintenance_due": z.object({
    trigger: z.enum(["calendar", "sensor"]),
    action: z.enum(["task", "notify", "service"]),
  }),
  "homestead.heat_option_changed": z.object({ action: z.enum(["created", "updated", "removed", "chosen"]) }),
  // Lot 11 · Trouvailles du Homestead (ADR 0038) : jamais un titre, un lien ni un prix.
  "homestead.find_captured": z.object({ via: z.enum(["app", "share", "voice"]), link: z.boolean() }),
  "homestead.find_changed": z.object({
    action: z.enum(["created", "updated", "sorted"]),
    kind: z.enum(["product", "idea", "resource"]),
  }),
  // Lot 8 · Inventaire (ADR 0034) : jamais un titre, un nom, un prix ni un numéro de série.
  "inventory.book_added": z.object({
    source: z.enum(["sylas", "openlibrary", "notion"]),
    format: z.enum(["paper", "ebook", "audio"]),
    status: z.enum(["wishlist", "to_read", "reading", "read", "abandoned"]),
  }),
  "inventory.book_status": z.object({ status: z.enum(["wishlist", "to_read", "reading", "read", "abandoned"]) }),
  // Lot 12 · Bibliothèque en 3D (ADR 0039) : des nombres et des sortes, jamais un titre, un genre de livre précis ni un nom de meuble.
  "inventory.shelves_changed": z.object({ action: z.enum(["layout", "resized", "labeled"]), site: z.enum(["homestead", "home"]) }),
  "inventory.placement_changed": z.object({
    action: z.enum(["placed", "moved", "removed", "scanned", "applied"]),
    site: z.enum(["homestead", "home"]),
    count: z.number().int().min(0),
  }),
  "inventory.genre_proposed": z.object({ source: z.enum(["openlibrary", "claude"]) }),
  "inventory.genre_set": z.object({ via: z.enum(["proposal", "manual"]), count: z.number().int().min(0) }),
  // Lot 12B : des niveaux et des nombres, jamais un nom de catégorie ni d'objet.
  "inventory.categories_changed": z.object({
    action: z.enum(["created", "updated", "removed"]),
    level: z.union([z.literal(1), z.literal(2)]),
  }),
  "inventory.object_saved": z.object({
    action: z.enum(["created", "updated"]),
    category: z.string().regex(/^[a-z]+$/),
    source: z.enum(["sylas", "wishlist", "amazon"]),
  }),
  // Lot 20 · commandes Amazon : des comptes, jamais un nom d'article.
  "inventory.amazon_imported": z.object({ lines: count, alreadyKnown: count }),
  "inventory.amazon_sorted": z.object({ decision: z.enum(["added", "ignored"]), lines: count }),
  "inventory.image_changed": z.object({ kind: z.enum(["cover", "photo"]), removed: z.boolean() }),
  "inventory.wish_saved": z.object({
    action: z.enum(["created", "updated"]),
    priority: z.enum(["high", "medium", "work", "goal", "low", "someday"]),
  }),
  "inventory.wish_obtained": z.object({ toInventory: z.boolean() }),
  // Consommables (30/12/2026) : combien d'unités ont bougé, jamais le nom ni ce qu'il reste.
  "inventory.consumable_saved": z.object({ action: z.enum(["created", "updated"]) }),
  "inventory.consumable_used": z.object({ count }),
  "inventory.consumable_restocked": z.object({ count }),
  "inventory.consumable_low": z.object({ empty: z.boolean() }),
  // Logements (30/12/2026) : le genre de logement, jamais lequel.
  // Lien public de la wishlist (30/12/2026) : ce qui a changé, jamais ce qui a été pris.
  "inventory.wishlist_link_changed": z.object({ action: z.enum(["created", "revoked", "claims_reset"]) }),
  "inventory.lodging_changed": z.object({ kind: z.enum(["object", "consumable"]), lodging: z.enum(["none", "site", "property"]) }),
  "inventory.lodging_adopted": z.object({ objects: count, consumables: count, lodging: z.enum(["site", "property"]) }),
  "inventory.loan_opened": z.object({ direction: z.enum(["out", "in"]), withTask: z.boolean() }),
  "inventory.loan_closed": z.object({ direction: z.enum(["out", "in"]), late: z.boolean() }),
  "inventory.loan_overdue": z.object({ direction: z.enum(["out", "in"]) }),
  "inventory.warranty_reminded": z.object({}),
  "import.notion_inventory_completed": z.object({ books: count, wishes: count, existing: count, refreshed: count.optional() }),
  "import.notion_bucket_completed": z.object({ destinations: count, existing: count }),
  "import.notion_finds_completed": z.object({ finds: count, places: count, notes: count, existing: count }),
  // Lot 9 · Maison connectée et Streameo (ADR 0035) : ni nom d'appareil, ni état, ni titre de vidéo.
  "home.synced": z.object({ entities: count, removed: count }),
  "home.action": z.object({
    domain: z.string().regex(/^[a-z_]+$/),
    service: z.string().regex(/^[a-z_]+$/),
    // « member » : un proche, dans son espace « Maison » (lot 16).
    source: z.enum(["alex", "automation", "member"]),
  }),
  "home.favorite_changed": z.object({ favorite: z.boolean() }),
  // ADR 0059 · Historique des capteurs choisis : ce qui a changé, jamais un nom de capteur, une pièce ni une valeur.
  "home.sensor_history_changed": z.object({ action: z.enum(["tracked", "stopped", "erased", "retention"]) }),
  "home.away_planned": z.object({ mailboxes: count, scenes: count }),
  "home.away_reply_set": z.object({}),
  "home.away_scene_applied": z.object({ step: z.enum(["away", "back"]) }),
  "home.away_cancelled": z.object({}),
  "media.playback_started": z.object({ kind: z.enum(["movie", "episode", "video"]), live: z.boolean() }),
  "media.playback_finished": z.object({ kind: z.enum(["movie", "episode", "video"]), firstTime: z.boolean() }),
  "media.watch_forgotten": z.object({}),
  "media.watchlist_changed": z.object({
    action: z.enum(["added", "seen", "unseen", "removed"]),
    kind: z.enum(["movie", "series", "video"]),
  }),
  // Lot 20 · export RGPD d'un service (Netflix) : des comptes, jamais un titre.
  "media.history_imported": z.object({ source: z.enum(["netflix"]), films: count, episodes: count }),
  // Lot 13 · Budget en euros (ADR 0044) : jamais un montant ni le nom d'un fournisseur.
  "budget.settings_updated": z.object({ fields: z.array(z.enum(["monthlyCapEur", "aiCapEur", "usdEurRate", "aiVatRate"])).min(1) }),
  "budget.fixed_cost_changed": z.object({
    action: z.enum(["created", "updated", "deleted"]),
    kind: z.enum(["hosting", "storage", "domain", "subscription", "other"]),
  }),
  "ai.prices_updated": z.object({ model: id }),
  // Lot 18 : fournisseurs et routage de l'IA (jamais une adresse ni un modèle : ce qui a changé).
  "ai.provider_changed": z.object({ provider: z.enum(["anthropic", "ollama"]), enabled: z.boolean(), categories: count }),
  "ai.route_changed": z.object({ purpose: id, routed: z.boolean(), fallback: z.boolean() }),
  // Lot 14B · Fenêtres des projets : la nature de ce qui change, jamais un montant ni un nom.
  "business.allowance_cap_saved": z.object({ kind: allowanceKind, year: z.number().int() }),
  "business.allowance_changed": z.object({ action: z.enum(["created", "deleted"]), kind: allowanceKind }),
  "business.funding_changed": z.object({
    // Plan unique 32 : tranches et rapprochement des versements (jamais un montant ni un nom).
    action: z.enum(["created", "updated", "archived", "installment_added", "installment_removed", "receipt_linked", "receipt_unlinked"]),
    kind: z.enum(["sponsor", "subsidy"]),
  }),
  "business.payout_changed": z.object({
    // Plan unique 34 : correction et rapprochement avec une rentrée du compte personnel (jamais un montant).
    action: z.enum(["created", "deleted", "updated", "receipt_linked", "receipt_unlinked"]),
    kind: z.enum(["royalties", "dividend", "other"]),
  }),
  // Plan unique 34 : un repère fiscal validé ou dévalidé par Alex (jamais sa valeur).
  "business.tax_param_changed": z.object({ action: z.enum(["validated", "unvalidated"]) }),
  // Plan unique 28 : statut ou étoile d'un projet (jamais son nom).
  "project.settings_changed": z.object({
    status: z.enum(["active", "waiting", "archived"]),
    favorite: z.boolean(),
    // Plan unique 31 : seulement s'il y a une description, jamais son texte.
    described: z.boolean().optional(),
  }),
  // Plan unique 29 : Alex a ouvert la fenêtre d'un projet (la carte résume ce qui a changé depuis).
  "project.seen": z.object({}),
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
  "task.status_changed": "Tâche : état changé",
  "flow.block_changed": "Agenda : période de flow modifiée",
  "flow.task_assigned": "Agenda : tâche rangée dans une période de flow",
  "flow.task_removed": "Agenda : tâche sortie d'une période de flow",
  "task.completed": "Tâche faite",
  "task.captured": "Tâche capturée",
  "task.legal_review_recorded": "Veille légale : contrôle de janvier noté",
  "focus.started": "Concentration commencée",
  "focus.changed": "Concentration : pause, reprise ou prolongation",
  "focus.ended": "Concentration finie",
  "calendar.change_queued": "Agenda : changement à envoyer",
  "calendar.change_pushed": "Agenda : changement envoyé",
  "calendar.change_conflicted": "Agenda : conflit",
  "calendar.change_failed": "Agenda : envoi en échec",
  "calendar.event_classified": "Agenda : rendez-vous rangé dans une sous-casquette",
  "calendar.event_habit_linked": "Agenda : rendez-vous relié à une habitude",
  "calendar.event_became_task": "Agenda : événement transformé en tâche",
  "calendar.task_became_event": "Agenda : tâche transformée en événement",
  "calendar.overlap_accepted": "Agenda : chevauchement gardé cette fois",
  "calendar.overlap_reactivated": "Agenda : alerte de chevauchement réactivée",
  "calendar.overlap_suggestion_dismissed": "Agenda : proposition de SYLAS ignorée",
  "calendar.place_changed": "Agenda : lieu fréquent",
  "calendar.commute_changed": "Agenda : trajet mesuré",
  "calendar.routes_changed": "Agenda : itinéraires Google",
  "automation.template_applied": "Modèle de tâches appliqué",
  "automation.deadline_task_created": "Échéance récurrente : tâche créée",
  "deadline.changed": "Échéance récurrente : ajoutée, modifiée ou retirée",
  "task_category.changed": "Catégorie de tâches : ajoutée ou modifiée",
  "task_template.changed": "Modèle de tâches : ajouté, modifié, activé, coupé ou retiré",
  "member.invited": "Proches : invitation créée",
  "member.invitation_revoked": "Proches : invitation annulée",
  "member.joined": "Proches : compte créé depuis une invitation",
  "member.removed": "Proches : accès retiré",
  "member.spaces_changed": "Proches : espaces ouverts modifiés",
  "member.book_requested": "Proches : un livre demandé",
  "member.book_request_cancelled": "Proches : demande de livre retirée",
  "member.calendar_shared": "Proches : calendrier partagé ou repris",
  "member.streameo_profile_assigned": "Proches : profil Streameo relié ou délié",
  "member.trip_shared": "Proches : voyage partagé",
  "member.wish_reserved": "Proches : wishlist mise à jour",
  "member.wish_released": "Proches : wishlist mise à jour",
  "import.notion_completed": "Import Notion",
  "mail.received": "Mail reçu",
  "mail.triaged": "Mail trié",
  "mail.reply_queued": "Réponse à envoyer",
  "mail.sent": "Mail envoyé",
  "communication.transformed": "Mail ou message transformé en élément",
  "mail.followup_changed": "Mails : suivi d'une réponse attendue",
  "mail.old_mails_changed": "Mails : vieux mails (limite d'âge, ménage)",
  "mail.composition_saved": "Mails : brouillon enregistré",
  "mail.composition_queued": "Mails : nouveau mail à envoyer",
  "mail.composition_discarded": "Mails : brouillon supprimé",
  "mail.composition_started": "Mails : réponse ou transfert commencé",
  "mail.composition_attached": "Mails : pièce jointe ajoutée",
  "mail.composition_detached": "Mails : pièce jointe retirée",
  "mail.signature_saved": "Mails : signature enregistrée",
  "mail.signature_deleted": "Mails : signature supprimée",
  "mail.logo_added": "Mails : logo de signature ajouté",
  "writing.style_changed": "Rédaction : profil de style changé",
  "mail.composition_restored": "Mails : version d'un brouillon restaurée",
  "mail.sender_context_changed": "Mails : expéditeur relié à une casquette",
  "crm.contacts_imported": "Contacts : fichier importé",
  "crm.import_undone": "Contacts : import annulé",
  "crm.proposals_decided": "Contacts : fiches proposées, décision",
  "crm.linkedin_imported": "CRM : liens LinkedIn relus",
  "messages.shared_changed": "Messages : extrait partagé modifié",
  "messages.relay_changed": "Messages : état de la relève du Mac",
  "messages.catchup_requested": "Messages : rattrapage demandé à la relève du Mac",
  "messages.threads_ingested": "Messages : conversations relevées",
  "messages.thread_settings_changed": "Messages : réglage d'une conversation",
  "messages.logo_changed": "Messages : logo d'une plateforme",
  "messages.read_changed": "Messages : lu ou non lu",
  "messages.read_reported": "Messages : lectures reportées par le Mac",
  "messages.media_changed": "Messages : pièce demandée ou reçue",
  "messages.transcript_changed": "Messages : vocal transcrit",
  "messages.recap_seen": "Messages : résumé consulté",
  "engagements.changed": "Engagements : promesse, changement, décision ou rendez-vous proposé traité",
  "messages.alerts_changed": "Messages : alertes ou gestes réglés",
  "messages.draft_changed": "Messages : brouillon de réponse",
  "messages.send_changed": "Messages : envoi d'une réponse",
  "crm.directory_changed": "Contacts : annuaire, favori ou liste modifié",
  "crm.exported": "Contacts : carnet exporté",
  "crm.identity_changed": "Contacts : identité ou lien modifié",
  "calendar.participation_changed": "Agenda : participation consignée",
  "mail.categories_changed": "Mails : catégories modifiées",
  "mail.read_changed": "Mails : lu ou non lu",
  "mail.star_changed": "Mails : importance modifiée",
  "mail.managed": "Mails : conversations rangées ou marquées",
  "mail.sender_block_changed": "Mails : expéditeur bloqué ou débloqué",
  "mail.important_suggestion_decided": "Mails : suggestion « Important » ignorée ou rétablie",
  "mail.unsubscribe_started": "Mails : désabonnement demandé par Alex",
  "mail.rule_changed": "Mails : règle de classement appliquée, retirée ou annulée",
  "mail.undone": "Mails : geste annulé",
  "mail.snoozed": "Mails : mise en attente",
  "appearance.changed": "Apparence modifiée",
  "slack.waiting_synced": "Slack : messages qui t'attendent relevés",
  "slack.waiting_changed": "Slack : liens, suivi ou tâche modifiés",
  "mail.send_failed": "Envoi de mail en échec",
  "mail.archive_requested": "Mail à ranger chez le fournisseur",
  "parcel.updated": "Colis mis à jour",
  "mail.bill_paid": "Facture notée payée",
  "ai.proposal_created": "Proposition de l'IA",
  "ai.proposal_decided": "Proposition de l'IA : décision",
  "assistant.briefing_created": "Briefing rédigé",
  "assistant.remark_dismissed": "Remarque de SYLAS écartée",
  "hub.request_received": "Demande d'un utilisateur",
  "hub.request_status_changed": "Méga hub : état d'une demande changé",
  "hub.task_close_requested": "Méga hub : fermeture demandée",
  "hub.task_closed": "Méga hub : tâche fermée dans l'app",
  "hub.task_close_failed": "Méga hub : fermeture en échec",
  "automation.rule_failed": "Automatisation en échec",
  "crm.contact_change_queued": "Contacts : changement à envoyer",
  "crm.contact_change_pushed": "Contacts : changement envoyé",
  "crm.contact_change_conflicted": "Contacts : conflit",
  "crm.contact_change_failed": "Contacts : envoi en échec",
  "crm.interaction_recorded": "CRM : échange noté",
  "crm.encounter_recorded": "Contacts : rencontre notée",
  "crm.encounter_changed": "Contacts : rencontre corrigée",
  "crm.duplicate_decided": "Contacts : doublon examiné",
  "crm.queue_decided": "Contacts : question « À compléter » traitée",
  "crm.field_change_undone": "Contacts : complément de fiche annulé",
  "crm.touch_changed": "Contacts : relation à entretenir réglée",
  "crm.gift_changed": "Contacts : cadeau modifié",
  "crm.change_noted": "Contacts : changement noté",
  "calendar.meeting_prepared": "Agenda : rendez-vous préparé",
  "crm.network_changed": "Contacts : place dans « Mon réseau » modifiée",
  "crm.person_merged": "Contacts : fiches fusionnées",
  "crm.merge_undone": "Contacts : fusion annulée",
  "health.intake_recorded": "Santé : prise notée",
  "health.record_changed": "Santé : fiche, génome, contacts d'urgence ou observation modifiés",
  "shopping.list_changed": "Liste de courses modifiée",
  "document.import_queued": "Document à ranger",
  "document.import_completed": "Document rangé",
  "document.import_failed": "Document : rangement en échec",
  "document.read": "Document lu par Claude",
  "document.person_added": "Document : personne citée ajoutée aux contacts",
  "document.coverage_changed": "Document : fiche de couverture modifiée",
  "document.coverage_hint": "Document : assurance de l'employeur relevée",
  "document.claim_changed": "Document : demande de remboursement suivie",
  "drop.sorted": "Dépôt trié",
  "agent.created": "Agents : agent créé",
  "agent.updated": "Agents : agent modifié",
  "agent.revoked": "Agents : agent révoqué",
  "agent.policy_changed": "Agents : règle d'une action",
  "agents.paused": "Agents : arrêt général",
  "finance.category_queued": "Finances : catégorie à écrire dans Actual",
  "finance.category_pushed": "Finances : catégorie écrite dans Actual",
  "finance.category_conflicted": "Finances : catégorie déjà changée dans Actual",
  "finance.category_failed": "Finances : écriture dans Actual en échec",
  "finance.suggestion_made": "Finances : catégorie proposée",
  "finance.bank_sync_requested": "Finances : synchro bancaire",
  "finance.advance_marked": "Finances : avance à rembourser",
  "finance.property_changed": "Finances : bien immobilier",
  "sport.workout_recorded": "Sport : séance enregistrée",
  "sport.arrival_noted": "Sport : arrivée à la salle",
  "sport.checkin_noted": "Sport : passage à la salle pendant la séance",
  "sport.workout_dismissed": "Sport : arrivée sans séance",
  "sport.workout_changed": "Sport : séance modifiée",
  "sport.health_received": "Apple Santé : envoi reçu",
  "sport.goal_achieved": "Sport : objectif atteint",
  "sport.goal_confirmed": "Sport : résultat confirmé",
  "sport.medal_earned": "Sport : médaille",
  "sport.record_set": "Sport : nouveau record",
  "sport.skill_progressed": "Sport : étape franchie",
  "sport.strava_archive_imported": "Sport : archive Strava importée",
  "sport.activity_file_imported": "Sport : fichier d'activité importé",
  "sport.trek_changed": "Sport : trek regroupé",
  "sport.advice_decided": "Sport : conseil accepté ou refusé",
  "sport.plan_changed": "Sport : plan d'entraînement modifié",
  "sport.maintenance_done": "Sport : entretien fait",
  "health.metrics_received": "Santé : mesures reçues",
  "health.observations_received": "Santé : observations reçues",
  "journal.entry_written": "Journal : entrée écrite",
  "journal.day_captured": "Journal : journée photographiée",
  "habit.checked": "Habitude cochée",
  "habit.measured": "Mesure d'une habitude notée",
  "habit.changed": "Habitude modifiée",
  "import.notion_habits_completed": "Import Notion : habitudes",
  "travel.country_discovered": "Voyages : nouveau pays",
  "travel.photos_read": "Voyages : photos lues dans Immich",
  "travel.journal_drafted": "Voyages : carnet rédigé",
  "travel.train_route_changed": "Voyages : trajet en train",
  "travel.home_station_changed": "Voyages : gare de départ",
  "travel.rides_imported": "Voyages : trajets Uber et Bolt importés",
  "travel.import_applied": "Voyages : export Pin Traveler importé",
  "travel.import_undone": "Voyages : import annulé",
  "travel.companion_changed": "Voyages : accompagnant d'un voyage",
  "travel.year_review_saved": "Voyages : bilan de l'année réglé",
  "travel.import_deposited": "Voyages : export déposé par le Mac",
  "travel.watch_changed": "Voyages : dossier surveillé suspendu ou repris",
  "travel.reminder_sent": "Voyages : rappel de l'atlas",
  "travel.map_colors_changed": "Voyages : couleurs de la carte modifiées",
  "travel.place_merged": "Voyages : deux fiches d'un lieu fusionnées",
  "travel.wish_saved": "Voyages : souhait enregistré",
  "travel.wish_extras_changed": "Voyages : liens ou compagnons d'un souhait modifiés",
  "travel.wish_removed": "Voyages : souhait retiré",
  "travel.wish_planned": "Voyages : souhait devenu un voyage",
  "hof.ticket_filed": "Hall of Fame : billet rangé",
  "hof.booking_read": "Hall of Fame : réservation lue",
  "hof.trophy_earned": "Hall of Fame : trophée gagné",
  "hof.bucket_checked": "Hall of Fame : bucket list",
  "hof.goal_achieved": "Hall of Fame : objectif de l'année atteint",
  "objective.learning_changed": "Objectifs : apprentissage",
  "objective.career_changed": "Objectifs : carrière",
  "objective.finance_changed": "Objectifs : finance",
  "objective.next_action_set": "Objectifs : prochaine action",
  "objective.review_saved": "Objectifs : bilan du mois",
  "hof.recap_computed": "Hall of Fame : récap de l'année",
  "hof.idea_proposed": "Hall of Fame : idée du mois",
  "note.saved": "Notes : note enregistrée",
  "note.memo_received": "Notes : mémo vocal reçu",
  "note.memo_summarized": "Notes : compte rendu rédigé",
  "import.notion_knowledge_completed": "Import Notion : notes et Homestead",
  "import.notion_finds_completed": "Import Notion : trouvailles et lieux du Homestead",
  "homestead.space_changed": "Homestead : espace",
  "homestead.garden_reminded": "Homestead : rappel du potager",
  "homestead.listing_added": "Homestead : annonce de terrain",
  "homestead.listing_rated": "Homestead : annonce triée",
  "homestead.alert_read": "Homestead : alerte immobilière lue",
  "homestead.plan_changed": "Homestead : terrain ou relief",
  "homestead.part_changed": "Homestead : partie du plan 3D",
  "homestead.line_changed": "Homestead : rigole, tuyau ou câble",
  "homestead.flow_changed": "Homestead : flux estimé",
  "homestead.maintenance_changed": "Homestead : règle d'entretien",
  "homestead.maintenance_due": "Homestead : entretien à faire",
  "homestead.heat_option_changed": "Homestead : option de chauffage",
  "homestead.find_captured": "Homestead : trouvaille ajoutée",
  "homestead.find_changed": "Homestead : trouvaille rangée",
  "inventory.book_added": "Inventaire : livre ajouté",
  "inventory.book_status": "Inventaire : lecture",
  "inventory.shelves_changed": "Inventaire : étagères d'un meuble",
  "inventory.placement_changed": "Inventaire : livres rangés",
  "inventory.genre_proposed": "Inventaire : genre proposé",
  "inventory.genre_set": "Inventaire : genre validé",
  "inventory.categories_changed": "Inventaire : catégories des objets",
  "inventory.object_saved": "Inventaire : objet",
  "inventory.amazon_imported": "Inventaire : commandes Amazon importées",
  "inventory.amazon_sorted": "Inventaire : commandes Amazon triées",
  "inventory.image_changed": "Inventaire : couverture ou photo",
  "inventory.wish_saved": "Inventaire : envie",
  "inventory.wish_obtained": "Inventaire : envie obtenue",
  "inventory.consumable_saved": "Inventaire : consommable",
  "inventory.consumable_used": "Inventaire : consommable entamé",
  "inventory.consumable_restocked": "Inventaire : consommable racheté",
  "inventory.consumable_low": "Inventaire : consommable presque fini",
  "inventory.wishlist_link_changed": "Inventaire : lien de la wishlist",
  "inventory.lodging_changed": "Inventaire : rangé dans un logement",
  "inventory.lodging_adopted": "Inventaire : tout rangé dans un logement",
  "inventory.loan_opened": "Inventaire : prêt",
  "inventory.loan_closed": "Inventaire : retour de prêt",
  "inventory.loan_overdue": "Inventaire : prêt en retard",
  "inventory.warranty_reminded": "Inventaire : fin de garantie",
  "import.notion_inventory_completed": "Import Notion : bibliothèque et wishlist",
  "import.notion_bucket_completed": "Import Notion : bucket list des voyages",
  "home.synced": "Maison : appareils relus",
  "home.action": "Maison : action",
  "home.favorite_changed": "Maison : appareil épinglé",
  "home.sensor_history_changed": "Maison : historique des capteurs modifié",
  "home.away_planned": "Maison : mode absence prévu",
  "home.away_reply_set": "Maison : réponse automatique posée",
  "home.away_scene_applied": "Maison : scène d'absence ou de retour",
  "home.away_cancelled": "Maison : mode absence annulé",
  "media.playback_started": "Streameo : lecture lancée",
  "media.playback_finished": "Streameo : vidéo finie",
  "media.watch_forgotten": "Streameo : lecture oubliée",
  "media.watchlist_changed": "Streameo : liste « À voir » modifiée",
  "media.history_imported": "Streameo : historique importé (Netflix)",
  "budget.settings_updated": "Budget : plafonds modifiés",
  "budget.fixed_cost_changed": "Budget : coût fixe",
  "business.allowance_cap_saved": "Projets : plafond de défraiement",
  "business.allowance_changed": "Projets : journée défrayée",
  "business.funding_changed": "Projets : sponsor ou subside",
  "business.payout_changed": "Projets : versement reçu",
  "business.tax_param_changed": "Projets : repère fiscal validé",
  "project.settings_changed": "Projets : statut ou favori",
  "project.seen": "Projets : fenêtre ouverte",
  "ai.prices_updated": "IA : prix d'un modèle",
  "ai.provider_changed": "IA : fournisseur",
  "ai.route_changed": "IA : modèle d'un usage",
};

export function isEventType(value: string): value is EventType {
  return Object.hasOwn(EVENT_SCHEMAS, value);
}
