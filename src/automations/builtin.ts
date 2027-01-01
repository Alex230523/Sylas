import { z } from "zod";
import { classifyPersonalEvents } from "./event-contexts";
import { AppError } from "../lib/errors";
import type { Pool, PoolClient, Queryable } from "../lib/db";
import type { ConsumedEvent } from "../lib/events/consume";
import type { Logger } from "../lib/logger";
import { listContexts } from "../lib/contexts/contexts";
import { linkItems } from "../lib/items/links";
import { notify } from "../lib/notifications/notifications";
import { addDays, localDate, startOfLocalDay } from "../lib/time";
import { callClaudeJson, type AiDeps } from "../ai/gateway";
import { PURPOSES } from "../ai/models";
import { captureJsonSchema, captureResultSchema, captureSystemPrompt, captureUserContent } from "../ai/prompts/sort-capture";
import { createMorningBriefing, createWeeklyReview, gatherMorningFacts } from "../domains/assistant/briefings";
import { remindMissingLegalReview } from "../domains/tasks/legal-review";
import { planFlowFills } from "../domains/calendar/flow";
import { createProposal } from "../domains/assistant/proposals";
import type { WeatherDeps } from "../domains/assistant/weather";
import { listOccurrences, listStartingOccurrences } from "../domains/calendar/events";
import { freeSlots, placeTasks } from "../domains/calendar/free-slots";
import { createNewsletterDigest, newsletterCount } from "../domains/mail/digest";
import { proposeReply } from "../domains/mail/drafts";
import { classifyIncoming } from "../domains/mail/followup-rules";
import { followSentCopy, followSentReply, followupOfMail, listFollowups, prepareNudge, recordIncoming } from "../domains/mail/followups";
import { senderLabel } from "../domains/mail/message";
import { queueArchive } from "../domains/mail/outbox";
import { sendReturnReminders, upsertParcelFromMail, type ParcelExtract } from "../domains/mail/parcels";
import { recordMailRequest, type Priority } from "../domains/hub/requests";
import { listHubApps } from "../domains/hub/hub";
import { createHubWeekly } from "../domains/hub/weekly";
import { generateDeadlineTasks, pendingDeadlineTasks } from "../domains/tasks/deadlines";
import { listDayReview, pendingReview } from "../domains/tasks/day-review";
import { listTemplates } from "../domains/tasks/templates";
import { createTask, getTask, listSchedulableTasks, setTaskStatus, updateTask } from "../domains/tasks/tasks";
import { prepareUpcomingEvents, PREPARATION_HORIZON_DAYS } from "./event-preparation";
import { updateExchangeHistory } from "./crm-history";
import { autofillFromSignatures } from "../domains/crm/completion";
import { refreshSuggestions } from "../domains/crm/network";
import { createGiftTasks, notifyBirthdays, notifyDueContacts, prepareMeetings } from "./crm-reminders";
import { createVaccineTasks, handleLowStock, notifyDueSlots } from "./health-reminders";
import { createRenewalTasks, tidyDocumentImports } from "./document-reminders";
import { createConsentTasks, createFiscalTasks, createMonthlyReviewTask } from "./finance-reminders";
import {
  adviceAfterWorkout,
  afterWorkoutRecorded,
  autoHabits,
  checkReadiness,
  eveningJournal,
  maintenanceTasks,
  remindUnkeptRuns,
} from "./sport-reminders";
import {
  monthlyIdea,
  queueBookingFromEvent,
  readBookings,
  travelJournals,
  trophyFromEvent,
  trophySweep,
  yearRecap,
} from "./memory-reminders";
import { gardenCalendar, queueLandFromEvent, readLandAlerts, summarizeMemos } from "./knowledge-reminders";
import { GARDEN_ACTIONS } from "../domains/homestead/format";
import { overdueLoanReminders, warrantyReminders } from "./inventory-reminders";
import { backlogReminder, departureReminders, depositReceived, returnReminders } from "./travel-reminders";
import { awayMode, movieEvening, type HomeDeps } from "./home-reminders";
import { homesteadMaintenance } from "./homestead-maintenance";
import { processFinds } from "./homestead-finds";
import { proposeGenres, type SubjectSource } from "./book-genres";
import type { LinkPreviewer } from "../connectors/link-preview";

/**
 * Code des automatisations fournies par SYLAS (catalogue : catalog.ts).
 *
 * Deux façons de travailler :
 * - `onEvent` réagit à un événement du journal DANS la transaction du moteur :
 *   lecture et écriture en base seulement, jamais d'appel réseau (une
 *   transaction ne doit pas attendre Claude ou Gmail) ;
 * - `onSchedule` tourne à son horaire (ou tout de suite si un événement
 *   « réveille » la règle) : c'est là que se font les appels à Claude.
 *
 * Chaque fonction sait faire un ESSAI À BLANC (`dryRun`) : elle dit ce
 * qu'elle ferait, sans rien écrire ni appeler l'IA (bouton « Tester »).
 * Les résumés du journal disent ce qui s'est passé SANS contenu (« 1 tâche
 * créée ») : les éléments touchés sont dans `itemIds`, et les détails lisibles
 * (`details`) ne servent qu'à l'affichage immédiat d'un essai.
 */
export type AutomationDeps = {
  ai: AiDeps;
  weather?: WeatherDeps;
  logger?: Logger;
  home?: HomeDeps;
  /** Aperçu des liens (lot 11) ; absent = lu depuis l'environnement, `null` = coupé. */
  linkPreview?: LinkPreviewer | null;
  /** Sujets des livres (lot 12) ; absent = Open Library d'après l'environnement, `null` = coupé. */
  books?: SubjectSource | null;
};

export type RunContext = {
  pool: Pool;
  deps: AutomationDeps;
  actor: `automation:${string}`;
  now: Date;
  today: string;
  dryRun: boolean;
  signal?: AbortSignal;
};

export type EventRunContext = RunContext & { client: PoolClient; event: ConsumedEvent };

export type RuleOutcome = {
  status?: "ok" | "skipped";
  summary: string;
  itemIds?: string[];
  /** Détail lisible (titres…) montré après un essai, jamais gardé dans le journal. */
  details?: string[];
};

export type BuiltinHandler = {
  onEvent?: (ctx: EventRunContext) => Promise<RuleOutcome | null>;
  onSchedule?: (ctx: RunContext) => Promise<RuleOutcome>;
  /** Pour une règle sans `onEvent` : cet événement demande un passage tout de suite. */
  wakeOn?: (event: ConsumedEvent) => boolean;
};

const plural = (n: number, one: string, many: string) => `${n} ${n > 1 ? many : one}`;

type MailFacts = {
  subject: string;
  summary: string | null;
  context_id: string | null;
  due_on: string | null;
  urgency: number | null;
  folder: string;
  is_bulk: boolean;
  handled_at: Date | null;
  connector_id: string;
  thread_id: string | null;
  from_name: string | null;
  from_address: string | null;
  received_at: Date;
  extracted: { parcel?: unknown; appRequest?: unknown };
};

async function mailFacts(db: Queryable, itemId: string): Promise<MailFacts | null> {
  return (
    (
      await db.query<MailFacts>(
        `SELECT m.subject, t.summary, i.context_id, t.due_on, t.urgency, m.folder, m.is_bulk, m.handled_at, m.connector_id, m.thread_id,
                m.from_name, m.from_address, m.received_at, coalesce(t.extracted, '{}'::jsonb) AS extracted
           FROM mail_messages m JOIN items i ON i.id = m.item_id LEFT JOIN mail_triage t ON t.item_id = m.item_id
          WHERE m.item_id = $1 AND i.archived_at IS NULL`,
        [itemId],
      )
    ).rows[0] ?? null
  );
}

/** Tâches créées depuis un élément (lien « Créé depuis »), avec leur état. */
async function tasksCreatedFrom(db: Queryable, itemId: string): Promise<{ id: string; status: string }[]> {
  return (
    await db.query<{ id: string; status: string }>(
      `SELECT t.item_id AS id, t.status FROM item_links l JOIN tasks t ON t.item_id = l.from_item_id
        WHERE l.to_item_id = $1 AND l.relation = 'created_from'`,
      [itemId],
    )
  ).rows;
}

const parcelSchema = z.object({
  merchant: z.string(),
  orderNumber: z.string().nullable(),
  carrier: z.string().nullable(),
  trackingNumber: z.string().nullable(),
  trackingUrl: z.string().nullable(),
  status: z.enum(["ordered", "shipped", "delivered", "cancelled"]),
  orderedOn: z.string().nullable(),
  expectedOn: z.string().nullable(),
  deliveredOn: z.string().nullable(),
}) satisfies z.ZodType<ParcelExtract>;

const appRequestSchema = z.object({
  app: z.string(),
  priority: z.enum(["low", "normal", "high", "urgent"]),
  requesterName: z.string().nullable(),
  requesterEmail: z.string().nullable(),
});

const isTriaged = (event: ConsumedEvent, check: (payload: Record<string, unknown>) => boolean) =>
  event.type === "mail.triaged" && Boolean(event.itemId) && check(event.payload);

export const BUILTIN_HANDLERS: Record<string, BuiltinHandler> = {
  "briefing-du-matin": {
    async onSchedule(ctx) {
      if (ctx.dryRun) {
        const facts = await gatherMorningFacts(ctx.pool, { now: ctx.now, weather: ctx.deps.weather });
        return {
          summary: `Rédigerait le briefing du ${ctx.today} avec Claude Sonnet`,
          details: [
            `Météo : ${facts.weather ? "disponible" : "indisponible"}`,
            `${plural(facts.agenda?.length ?? 0, "événement", "événements")} aujourd'hui`,
            `${plural(facts.tasksToday ?? 0, "tâche", "tâches")} pour aujourd'hui ou en retard`,
            `${plural(facts.mails?.waiting ?? 0, "mail", "mails")} à traiter`,
          ],
        };
      }
      const { created } = await createMorningBriefing(
        ctx.pool,
        { ...ctx.deps.ai, weather: ctx.deps.weather },
        { now: ctx.now, actor: ctx.actor, signal: ctx.signal },
      );
      return created ? { summary: "briefing du jour rédigé" } : { status: "skipped", summary: "briefing du jour déjà écrit" };
    },
  },

  "revue-du-dimanche": {
    async onSchedule(ctx) {
      if (ctx.dryRun) return { summary: `Rédigerait la revue de la semaine jusqu'au ${ctx.today} avec Claude Sonnet` };
      const { created } = await createWeeklyReview(ctx.pool, ctx.deps.ai, { now: ctx.now, actor: ctx.actor, signal: ctx.signal });
      return created ? { summary: "revue de la semaine rédigée" } : { status: "skipped", summary: "revue de la semaine déjà écrite" };
    },
  },

  "mail-vers-tache": {
    async onEvent(ctx) {
      const { event, client } = ctx;
      if (!isTriaged(event, (p) => p.type === "action")) return null;
      const mail = await mailFacts(client, event.itemId!);
      if (!mail) return null;
      if (mail.folder !== "inbox" || mail.handled_at)
        return { status: "skipped", summary: "mail déjà traité ou hors de la boîte", itemIds: [event.itemId!] };
      if ((await tasksCreatedFrom(client, event.itemId!)).length) {
        return { status: "skipped", summary: "une tâche existe déjà pour ce mail", itemIds: [event.itemId!] };
      }
      const title = (mail.summary?.trim() || mail.subject.trim() || "Traiter un mail").slice(0, 300);
      const importance = (mail.urgency ?? 2) >= 4 ? 4 : mail.urgency === 3 ? 3 : 2;
      if (ctx.dryRun) {
        return {
          summary: "créerait 1 tâche depuis le mail",
          itemIds: [event.itemId!],
          details: [`« ${title} »${mail.due_on ? `, échéance le ${mail.due_on}` : ""}`],
        };
      }
      const task = await createTask(
        client,
        {
          title,
          dueOn: mail.due_on,
          contextId: mail.context_id,
          importance,
          notes:
            `Mail de ${senderLabel(mail.from_address ? { name: mail.from_name, address: mail.from_address } : null)} : « ${mail.subject} »`.slice(
              0,
              2000,
            ),
          status: "todo",
        },
        ctx.actor,
      );
      await linkItems(client, { fromItemId: task.id, toItemId: event.itemId!, relation: "created_from" }, ctx.actor);
      return { summary: "1 tâche créée depuis le mail", itemIds: [task.id, event.itemId!] };
    },
  },

  "colis-et-retours": {
    async onEvent(ctx) {
      const { event, client } = ctx;
      if (!isTriaged(event, (p) => p.parcel === true)) return null;
      const mail = await mailFacts(client, event.itemId!);
      const parcel = parcelSchema.safeParse(mail?.extracted.parcel);
      if (!mail || !parcel.success) return { status: "skipped", summary: "aucun colis lisible dans le tri", itemIds: [event.itemId!] };
      if (ctx.dryRun)
        return { summary: "suivrait 1 colis", itemIds: [event.itemId!], details: [`${parcel.data.merchant} (${parcel.data.status})`] };
      const result = await upsertParcelFromMail(
        client,
        parcel.data,
        { itemId: event.itemId!, contextId: mail.context_id, receivedOn: localDate(mail.received_at) },
        ctx.actor,
      );
      if (!result) return { status: "skipped", summary: "colis sans magasin, ignoré", itemIds: [event.itemId!] };
      return { summary: result.created ? "1 colis suivi" : "colis mis à jour", itemIds: [result.itemId, event.itemId!] };
    },
    async onSchedule(ctx) {
      if (ctx.dryRun) {
        const due = await ctx.pool.query<{ n: number }>(
          `SELECT count(*)::int AS n FROM parcels WHERE status = 'delivered' AND return_reminded_at IS NULL AND return_until BETWEEN $1::date AND $1::date + 2`,
          [ctx.today],
        );
        return { summary: `enverrait ${plural(due.rows[0]?.n ?? 0, "rappel", "rappels")} de fin de délai de retour` };
      }
      const sent = await sendReturnReminders(ctx.pool, ctx.today);
      return sent
        ? { summary: `${plural(sent, "rappel envoyé", "rappels envoyés")}` }
        : { status: "skipped", summary: "aucun délai de retour à rappeler" };
    },
  },

  "demandes-vers-tickets": {
    async onEvent(ctx) {
      const { event, client } = ctx;
      if (!isTriaged(event, (p) => p.appRequest === true)) return null;
      const mail = await mailFacts(client, event.itemId!);
      const request = appRequestSchema.safeParse(mail?.extracted.appRequest);
      if (!mail || !request.success) return { status: "skipped", summary: "aucune demande lisible dans le tri", itemIds: [event.itemId!] };
      if (ctx.dryRun) return { summary: `ouvrirait 1 demande pour ${request.data.app}`, itemIds: [event.itemId!] };
      const created = await recordMailRequest(
        client,
        {
          mailItemId: event.itemId!,
          app: request.data.app,
          priority: request.data.priority as Priority,
          title: mail.subject.trim() || "(sans objet)",
          summary: mail.summary,
          requesterName: request.data.requesterName ?? mail.from_name,
          requesterEmail: request.data.requesterEmail ?? mail.from_address,
          receivedAt: mail.received_at,
        },
        ctx.actor,
      );
      return created
        ? { summary: `1 demande ouverte pour ${request.data.app}`, itemIds: [created, event.itemId!] }
        : { status: "skipped", summary: "demande déjà ouverte pour ce mail", itemIds: [event.itemId!] };
    },
  },

  "ranger-les-newsletters": {
    async onEvent(ctx) {
      const { event, client } = ctx;
      if (!isTriaged(event, (p) => p.type === "newsletter")) return null;
      if (ctx.dryRun) return { summary: "rangerait ce mail dans les archives du fournisseur", itemIds: [event.itemId!] };
      const queued = await queueArchive(client, event.itemId!, { automatic: true, actor: ctx.actor });
      return queued
        ? { summary: "newsletter envoyée aux archives", itemIds: [event.itemId!] }
        : { status: "skipped", summary: "déjà hors de la boîte de réception", itemIds: [event.itemId!] };
    },
  },

  "digest-newsletters": {
    async onSchedule(ctx) {
      if (ctx.dryRun) {
        const count = await newsletterCount(ctx.pool, new Date(ctx.now.getTime() - 7 * 86_400_000));
        return { summary: `résumerait ${plural(count, "newsletter", "newsletters")} des sept derniers jours avec Claude Haiku` };
      }
      const result = await createNewsletterDigest(ctx.pool, ctx.deps.ai, { now: ctx.now, actor: ctx.actor, signal: ctx.signal });
      if (result.created) return { summary: `digest de ${plural(result.newsletters, "newsletter", "newsletters")} rédigé` };
      return {
        status: "skipped",
        summary: result.newsletters === 0 ? "aucune newsletter cette semaine" : "digest de la semaine déjà écrit",
      };
    },
  },

  "en-attente-de-reponse": {
    async onEvent(ctx) {
      const { event, client } = ctx;
      if (!event.itemId) return null;
      if (event.type === "mail.sent") {
        const followUp = event.payload.followUp === true;
        if (ctx.dryRun) return followUp ? { summary: "suivrait la réponse", itemIds: [event.itemId] } : null;
        const opened = await followSentReply(client, event.itemId, followUp, ctx.actor, ctx.today);
        if (!opened) return null;
        return {
          summary: opened.created ? "réponse suivie (tâche en attente)" : "fil déjà suivi : le délai repart de cet envoi",
          itemIds: [opened.taskId, event.itemId],
        };
      }
      if (event.type !== "mail.received") return null;
      if (event.payload.folder === "sent") {
        // Un nouveau mail suivi n'a de fil qu'une fois sa copie revenue du fournisseur.
        if (ctx.dryRun) return null;
        const opened = await followSentCopy(client, event.itemId, ctx.actor, ctx.today);
        return opened ? { summary: "nouveau mail suivi (tâche en attente)", itemIds: [opened.taskId, event.itemId] } : null;
      }
      if (event.payload.folder !== "inbox") return null;
      const mail = await mailFacts(client, event.itemId);
      if (!mail) return null;
      // Une tâche mise « en attente » à la main sur un mail du fil, sans suivi : elle se ferme aussi à la vraie réponse.
      const kind = classifyIncoming({ from: mail.from_address, subject: mail.subject, isBulk: mail.is_bulk });
      const byHand =
        kind === "reply" && mail.thread_id
          ? (
              await client.query<{ id: string }>(
                `SELECT DISTINCT t.item_id AS id
                   FROM tasks t
                   JOIN item_links l ON l.from_item_id = t.item_id AND l.relation = 'created_from'
                   JOIN mail_messages m ON m.item_id = l.to_item_id
                  WHERE t.status = 'waiting' AND m.connector_id = $1 AND m.thread_id = $2 AND m.received_at < $3
                    AND NOT EXISTS (SELECT 1 FROM mail_followups f WHERE f.task_item_id = t.item_id)`,
                [mail.connector_id, mail.thread_id, mail.received_at],
              )
            ).rows
          : [];
      if (ctx.dryRun) {
        const followed = await followupOfMail(client, event.itemId, ctx.today);
        const n = byHand.length + (followed && kind === "reply" ? 1 : 0);
        return n ? { summary: `mettrait à jour ${plural(n, "suivi", "suivis")} : une réponse est arrivée`, itemIds: [event.itemId] } : null;
      }
      for (const task of byHand) await setTaskStatus(client, task.id, "done", ctx.actor, ctx.today);
      const outcome = await recordIncoming(client, event.itemId, ctx.actor, ctx.today);
      if (outcome?.kind === "failed")
        await notify(client, {
          level: "warning",
          title: "Un mail suivi n'est pas arrivé",
          body: "Le serveur du destinataire l'a refusé : vérifie l'adresse.",
          href: `/mails?vue=suivis&fil=${outcome.mailId}`,
          itemId: outcome.mailId,
          source: ctx.actor,
          dedupeKey: `suivi-echec-${outcome.followupId}-${ctx.today}`,
        });
      const itemIds = [...byHand.map((t) => t.id), ...(outcome ? [outcome.taskId] : []), event.itemId];
      const closed = byHand.length + (outcome?.closed ? 1 : 0);
      if (closed) return { summary: `réponse arrivée : ${plural(closed, "suivi fermé", "suivis fermés")}`, itemIds };
      if (!outcome) return null;
      if (outcome.kind === "failed") return { summary: "échec de livraison noté sur le suivi", itemIds };
      if (outcome.kind === "auto") return { summary: "réponse automatique : le suivi reste ouvert", itemIds };
      return { summary: `réponse partielle : ${plural(outcome.remaining, "personne", "personnes")} encore attendue(s)`, itemIds };
    },
    async onSchedule(ctx) {
      // Suivis arrivés à échéance : une relance est préparée (brouillon), jamais envoyée seule.
      const due = (await listFollowups(ctx.pool, { today: ctx.today, limit: 500 })).filter((f) => f.dueOn && f.dueOn <= ctx.today);
      if (ctx.dryRun) return { summary: `préparerait ${plural(due.length, "relance", "relances")} (sans les envoyer)` };
      let prepared = 0;
      const itemIds: string[] = [];
      for (const f of due) {
        // Le mail d'Alex n'est pas arrivé : relancer la même adresse n'avancerait à rien, l'écran demande de la corriger.
        if (f.state === "failed") continue;
        try {
          const own = (await mailFacts(ctx.pool, f.mailId))?.folder === "sent";
          // Un fil commencé par Alex n'a pas de mail reçu à donner à l'IA : le texte type suffit.
          if (own) await prepareNudge(ctx.pool, { id: f.id }, ctx.actor, ctx.today);
          else
            await proposeReply(ctx.pool, ctx.deps.ai, f.mailId, {
              instruction: `Relance courte et polie : Alex n'a pas reçu de réponse depuis ${f.delayDays} jours à son dernier message dans cet échange.`,
              actor: ctx.actor,
              signal: ctx.signal,
            });
        } catch (error) {
          // Brouillon d'Alex déjà ouvert, ou réponse en cours d'envoi : on ne l'écrase pas.
          if (!(error instanceof AppError)) throw error;
        }
        await updateTask(ctx.pool, f.taskId, { dueOn: addDays(ctx.today, f.delayDays) }, ctx.actor, ctx.today);
        await notify(ctx.pool, {
          level: "info",
          title: "Pas de réponse : une relance est prête",
          body: "Relis-la avant de l'envoyer.",
          href: `/mails?vue=suivis&fil=${f.mailId}`,
          itemId: f.mailId,
          source: ctx.actor,
          dedupeKey: `relance-${f.taskId}-${ctx.today}`,
        });
        prepared++;
        itemIds.push(f.taskId, f.mailId);
      }
      return prepared
        ? { summary: `${plural(prepared, "relance préparée", "relances préparées")}`, itemIds }
        : { status: "skipped", summary: "aucune réponse en retard" };
    },
  },

  "tache-fermee-par-action": {
    async onEvent(ctx) {
      const { event, client } = ctx;
      if (event.type !== "mail.sent" || !event.itemId) return null;
      const open = (await tasksCreatedFrom(client, event.itemId)).filter((t) => t.status === "todo" || t.status === "in_progress");
      if (!open.length) return null;
      if (ctx.dryRun) return { summary: `passerait ${plural(open.length, "tâche", "tâches")} à « fait »`, itemIds: open.map((t) => t.id) };
      for (const task of open) await setTaskStatus(client, task.id, "done", ctx.actor, ctx.today);
      return {
        summary: `réponse envoyée : ${plural(open.length, "tâche faite", "tâches faites")}`,
        itemIds: [...open.map((t) => t.id), event.itemId],
      };
    },
    async onSchedule(ctx) {
      // Créneaux d'agenda terminés depuis moins d'un jour, pour une tâche encore ouverte : SYLAS demande.
      const ended = (
        await ctx.pool.query<{ task_id: string; title: string }>(
          `SELECT DISTINCT t.item_id AS task_id, ti.title
             FROM tasks t
             JOIN items ti ON ti.id = t.item_id
             JOIN item_links l ON l.from_item_id = t.item_id AND l.relation = 'planned_in'
             JOIN calendar_occurrences o ON o.event_item_id = l.to_item_id
            WHERE t.status IN ('todo', 'in_progress') AND ti.archived_at IS NULL
              AND o.ends_at <= $1 AND o.ends_at > $1::timestamptz - interval '1 day'`,
          [ctx.now],
        )
      ).rows;
      if (ctx.dryRun)
        return {
          summary: `demanderait pour ${plural(ended.length, "tâche", "tâches")} si c'est fait`,
          itemIds: ended.map((t) => t.task_id),
        };
      let asked = 0;
      for (const task of ended) {
        const created = await notify(ctx.pool, {
          level: "info",
          title: "Créneau passé : c'est fait ?",
          body: `« ${task.title.slice(0, 150)} » : marque-la comme faite, ou replanifie-la.`,
          href: `/taches/${task.task_id}`,
          itemId: task.task_id,
          source: ctx.actor,
          dedupeKey: `creneau-passe-${task.task_id}`,
        });
        if (created) asked++;
      }
      return asked
        ? { summary: `${plural(asked, "question posée", "questions posées")}`, itemIds: ended.map((t) => t.task_id) }
        : { status: "skipped", summary: "aucun créneau passé à vérifier" };
    },
  },

  "semaine-planifiee": {
    async onSchedule(ctx) {
      const placements = await planWeek(ctx.pool, ctx.now, ctx.today);
      if (ctx.dryRun) {
        return {
          summary: `proposerait ${plural(placements.length, "créneau", "créneaux")} pour la semaine`,
          itemIds: placements.map((p) => p.taskId),
        };
      }
      for (const p of placements) {
        await createProposal(
          ctx.pool,
          {
            kind: "plan_task",
            payload: { taskId: p.taskId, date: localDate(p.start), time: localTimeOf(p.start), durationMinutes: p.minutes },
            source: "automation",
          },
          ctx.actor,
        );
      }
      if (!placements.length) return { status: "skipped", summary: "aucune tâche à placer ou aucun créneau libre" };
      await notify(ctx.pool, {
        level: "info",
        title: `SYLAS propose ${plural(placements.length, "créneau", "créneaux")} pour ta semaine`,
        body: "Valide ceux qui te conviennent : ils iront dans Apple Calendar.",
        href: "/assistant#propositions",
        source: ctx.actor,
        dedupeKey: `semaine-planifiee-${ctx.today}`,
        push: true,
      });
      return { summary: `${plural(placements.length, "créneau proposé", "créneaux proposés")}`, itemIds: placements.map((p) => p.taskId) };
    },
  },

  "flow-a-remplir": {
    async onSchedule(ctx) {
      const fills = await planFlowFills(ctx.pool, ctx.today);
      if (!fills.length) return { status: "skipped", summary: "aucune période de flow à remplir" };
      if (ctx.dryRun) {
        return {
          summary: `proposerait de remplir ${plural(fills.length, "période", "périodes")}`,
          itemIds: fills.flatMap((f) => f.taskIds),
          details: fills.map((f) => `${f.label} le ${f.date} : ${f.titles.length} tâche(s)`),
        };
      }
      for (const f of fills) {
        await createProposal(
          ctx.pool,
          { kind: "fill_flow", payload: { blockId: f.blockId, date: f.date, taskIds: f.taskIds }, source: "automation" },
          ctx.actor,
        );
      }
      await notify(ctx.pool, {
        level: "info",
        title: `SYLAS propose de remplir ${plural(fills.length, "période de flow", "périodes de flow")}`,
        body: "Valide ce qui te convient : les tâches iront dans la période, sans créer de rendez-vous.",
        href: "/assistant#propositions",
        source: ctx.actor,
        dedupeKey: `flow-a-remplir-${ctx.today}`,
      });
      return { summary: plural(fills.length, "période proposée", "périodes proposées"), itemIds: fills.flatMap((f) => f.taskIds) };
    },
  },

  "tache-vers-creneau": {
    async onEvent(ctx) {
      const { event, client } = ctx;
      if (event.type !== "item.created" || event.payload.kind !== "task" || !event.itemId) return null;
      const task = await getTask(client, event.itemId, ctx.today);
      if (!task?.estimateMinutes || task.plannedOn || !["todo", "in_progress"].includes(task.status)) return null;
      const busy = (await listOccurrences(client, ctx.now, new Date(ctx.now.getTime() + 8 * 86_400_000))).filter(
        (o) => !o.allDay && o.status !== "cancelled",
      );
      const slots = freeSlots({ busy, from: ctx.today, days: 7, now: ctx.now, minMinutes: task.estimateMinutes });
      const [slot] = placeTasks([{ id: task.id, minutes: task.estimateMinutes }], slots);
      if (!slot) return { status: "skipped", summary: "aucun créneau libre dans les sept jours", itemIds: [task.id] };
      if (ctx.dryRun)
        return {
          summary: "proposerait 1 créneau",
          itemIds: [task.id],
          details: [`le ${localDate(slot.start)} à ${localTimeOf(slot.start)}`],
        };
      await createProposal(
        client,
        {
          kind: "plan_task",
          payload: { taskId: task.id, date: localDate(slot.start), time: localTimeOf(slot.start), durationMinutes: task.estimateMinutes },
          source: "automation",
        },
        ctx.actor,
        { notify: true },
      );
      return { summary: "1 créneau proposé", itemIds: [task.id] };
    },
  },

  "tri-des-captures": {
    wakeOn: (event) => event.type === "task.captured" && event.payload.via === "shortcut",
    async onSchedule(ctx) {
      const pending = (
        await ctx.pool.query<{ id: string; title: string; notes: string | null }>(
          `SELECT i.id, i.title, i.summary AS notes
             FROM tasks t JOIN items i ON i.id = t.item_id
             JOIN events e ON e.item_id = i.id AND e.type = 'task.captured' AND e.payload->>'via' = 'shortcut'
            WHERE t.status = 'inbox' AND i.archived_at IS NULL AND NOT (i.metadata ? 'captureSortedAt')
            ORDER BY i.created_at LIMIT 20`,
        )
      ).rows;
      if (ctx.dryRun)
        return {
          summary: `rangerait ${plural(pending.length, "capture", "captures")} avec Claude Haiku`,
          itemIds: pending.map((p) => p.id),
        };
      if (!pending.length) return { status: "skipped", summary: "aucune capture à ranger" };
      const contexts = (await listContexts(ctx.pool)).filter((c) => !c.archived_at).map((c) => ({ id: c.id, label: c.label }));
      const ids = contexts.map((c) => c.id);
      const schema = captureResultSchema(ids);
      const weekday = new Intl.DateTimeFormat("fr-BE", { weekday: "long", timeZone: "Europe/Brussels" }).format(ctx.now);
      let sorted = 0;
      for (const capture of pending) {
        const { value } = await callClaudeJson(
          ctx.pool,
          ctx.deps.ai,
          {
            purpose: "captures",
            system: captureSystemPrompt(contexts),
            messages: [
              { role: "user", content: captureUserContent({ today: ctx.today, weekday, text: capture.title, notes: capture.notes }) },
            ],
            jsonSchema: captureJsonSchema(ids),
            maxTokens: 300,
            actor: ctx.actor,
            itemId: capture.id,
            signal: ctx.signal,
          },
          (raw) => schema.parse(raw),
        );
        await updateTask(
          ctx.pool,
          capture.id,
          {
            title: value.title,
            contextId: value.context,
            dueOn: value.dueOn,
            importance: value.importance,
            ...(value.confident ? { status: "todo" as const } : {}),
          },
          ctx.actor,
          ctx.today,
        );
        await ctx.pool.query(
          `UPDATE items SET metadata = metadata || jsonb_build_object('captureSortedAt', now(), 'captureModel', $2::text) WHERE id = $1`,
          [capture.id, PURPOSES.captures.model],
        );
        sorted++;
      }
      return { summary: `${plural(sorted, "capture rangée", "captures rangées")}`, itemIds: pending.map((p) => p.id) };
    },
  },

  "point-hebdo-hub": {
    async onSchedule(ctx) {
      if (ctx.dryRun) {
        const apps = await listHubApps(ctx.pool);
        return { summary: `rédigerait le point de ${plural(apps.length, "application", "applications")} avec Claude Sonnet` };
      }
      const { briefing, created } = await createHubWeekly(ctx.pool, ctx.deps.ai, { now: ctx.now, actor: ctx.actor, signal: ctx.signal });
      if (!briefing) return { status: "skipped", summary: "aucune application ni dépôt branché" };
      return created ? { summary: "point hebdo rédigé" } : { status: "skipped", summary: "point de la semaine déjà écrit" };
    },
  },

  "secrets-qui-expirent": {
    async onSchedule(ctx) {
      const expiring = (
        await ctx.pool.query<{ provider: string; expires: string }>(
          `SELECT provider, secret_expires_on::text AS expires FROM oauth_apps WHERE secret_expires_on IS NOT NULL AND secret_expires_on <= $1::date + 30`,
          [ctx.today],
        )
      ).rows;
      if (ctx.dryRun)
        return { summary: `préviendrait pour ${plural(expiring.length, "secret", "secrets")} qui expire(nt) dans les 30 jours` };
      for (const app of expiring) {
        const label = app.provider === "microsoft" ? "Microsoft (Outlook)" : "Google (Gmail)";
        await notify(ctx.pool, {
          level: "warning",
          title: `Le secret de l'application ${label} expire le ${app.expires.split("-").reverse().join("/")}`,
          body: "Crée un nouveau secret et colle-le dans Réglages › Mails, sinon la synchronisation s'arrêtera.",
          href: "/reglages/mails",
          source: ctx.actor,
          dedupeKey: `secret-expire-${app.provider}-${app.expires}`,
          push: true,
        });
      }
      return expiring.length
        ? { summary: `${plural(expiring.length, "alerte", "alertes")} d'expiration` }
        : { status: "skipped", summary: "aucun secret n'expire dans les 30 jours" };
    },
  },

  "preparation-evenements": {
    async onSchedule(ctx) {
      if (ctx.dryRun) {
        const templates = (await listTemplates(ctx.pool)).filter((t) => t.enabled);
        const occurrences = await listStartingOccurrences(
          ctx.pool,
          ctx.now,
          new Date(ctx.now.getTime() + PREPARATION_HORIZON_DAYS * 86_400_000),
        );
        return {
          summary: `présenterait ${plural(occurrences.length, "événement", "événements")} à ${plural(templates.length, "modèle actif", "modèles actifs")}`,
        };
      }
      const created = await prepareUpcomingEvents(ctx.pool, ctx.now);
      return created
        ? { summary: `${plural(created, "tâche créée", "tâches créées")}` }
        : { status: "skipped", summary: "rien à préparer" };
    },
  },

  "echeances-recurrentes": {
    async onSchedule(ctx) {
      if (ctx.dryRun) {
        const pending = await pendingDeadlineTasks(ctx.pool, ctx.today);
        return {
          summary: `créerait ${plural(pending.length, "tâche", "tâches")}`,
          details: pending.map((p) => `« ${p.title} » pour le ${p.dueOn}`),
        };
      }
      const created = await generateDeadlineTasks(ctx.pool, ctx.actor, ctx.today);
      return created
        ? { summary: `${plural(created, "tâche créée", "tâches créées")}` }
        : { status: "skipped", summary: "aucune échéance n'entre dans son délai" };
    },
  },

  "historique-des-echanges": {
    async onSchedule(ctx) {
      const result = await updateExchangeHistory(ctx.pool, ctx.now, { dryRun: ctx.dryRun });
      if (ctx.dryRun) {
        return {
          summary: `examinerait ${plural(result.recorded, "échange récent", "échanges récents")} et reconstruirait ${plural(result.rebuilt, "fiche", "fiches")}`,
        };
      }
      return result.recorded || result.rebuilt
        ? {
            summary: `${plural(result.recorded, "échange rangé", "échanges rangés")}, ${plural(result.rebuilt, "fiche reconstruite", "fiches reconstruites")}`,
          }
        : { status: "skipped", summary: "aucun nouvel échange" };
    },
  },

  "complement-des-fiches": {
    async onSchedule(ctx) {
      const { filled } = await autofillFromSignatures(ctx.pool, ctx.actor, ctx.now, { dryRun: ctx.dryRun });
      if (ctx.dryRun) return { summary: `compléterait ${plural(filled, "champ", "champs")}` };
      return filled
        ? { summary: `${plural(filled, "champ complété", "champs complétés")} depuis une signature` }
        : { status: "skipped", summary: "aucune fiche à compléter" };
    },
  },

  "proximite-du-reseau": {
    async onSchedule(ctx) {
      const { changed } = await refreshSuggestions(ctx.pool, ctx.actor, ctx.now, { dryRun: ctx.dryRun });
      if (ctx.dryRun) return { summary: `retiendrait ${plural(changed, "nouvelle suggestion", "nouvelles suggestions")}` };
      return changed
        ? { summary: `${plural(changed, "suggestion retenue", "suggestions retenues")}` }
        : { status: "skipped", summary: "aucune couronne suggérée ne change" };
    },
  },

  "preparation-rendez-vous": {
    async onSchedule(ctx) {
      const meetings = await prepareMeetings(ctx.pool, ctx.now, ctx.actor, ctx.dryRun);
      if (ctx.dryRun) return { summary: `préparerait ${plural(meetings.length, "rendez-vous", "rendez-vous")}`, itemIds: meetings };
      return meetings.length
        ? { summary: `${plural(meetings.length, "rendez-vous préparé", "rendez-vous préparés")}`, itemIds: meetings }
        : { status: "skipped", summary: "aucun rendez-vous avec une personne connue dans l'heure" };
    },
  },

  "relances-crm": {
    async onSchedule(ctx) {
      const birthdays = await notifyBirthdays(ctx.pool, ctx.today, ctx.actor, ctx.dryRun);
      const due = await notifyDueContacts(ctx.pool, ctx.actor, ctx.dryRun);
      const summary = `${plural(birthdays.length, "anniversaire", "anniversaires")}, ${plural(due.length, "relance", "relances")}`;
      if (ctx.dryRun) return { summary: `signalerait ${summary}`, itemIds: [...birthdays, ...due] };
      return birthdays.length || due.length
        ? { summary, itemIds: [...birthdays, ...due] }
        : { status: "skipped", summary: "aucun anniversaire ni relance aujourd'hui" };
    },
  },

  "casquettes-perso": {
    async onSchedule(ctx) {
      const items = await classifyPersonalEvents(ctx.pool, ctx.now, { dryRun: ctx.dryRun, actor: ctx.actor });
      if (ctx.dryRun) return { summary: `rangerait ${plural(items.length, "rendez-vous", "rendez-vous")}`, itemIds: items };
      return items.length
        ? { summary: `${plural(items.length, "rendez-vous rangé", "rendez-vous rangés")} par cercle`, itemIds: items }
        : { status: "skipped", summary: "aucun rendez-vous perso à ranger" };
    },
  },

  "anniversaire-cadeau": {
    async onSchedule(ctx) {
      const people = await createGiftTasks(ctx.pool, ctx.today, ctx.actor, ctx.dryRun);
      if (ctx.dryRun) return { summary: `créerait ${plural(people.length, "tâche", "tâches")} « cadeau »`, itemIds: people };
      return people.length
        ? { summary: `${plural(people.length, "tâche « cadeau » créée", "tâches « cadeau » créées")}`, itemIds: people }
        : { status: "skipped", summary: "aucun anniversaire à préparer" };
    },
  },

  "rappels-de-prise": {
    async onSchedule(ctx) {
      const slots = await notifyDueSlots(ctx.pool, ctx.now, ctx.actor, ctx.dryRun);
      const restock = await handleLowStock(ctx.pool, ctx.deps.ai.keyring, ctx.actor, ctx.dryRun);
      const summary = `${plural(slots.length, "rappel de prise", "rappels de prise")}, ${plural(restock.length, "stock bas", "stocks bas")}`;
      if (ctx.dryRun) return { summary: `enverrait ${summary}` };
      // Aucun nom dans le journal : seulement des nombres (ADR 0024).
      return slots.length || restock.length ? { summary } : { status: "skipped", summary: "aucune prise à rappeler, aucun stock bas" };
    },
  },

  "documents-qui-expirent": {
    async onSchedule(ctx) {
      const documents = await createRenewalTasks(ctx.pool, ctx.today, ctx.actor, ctx.dryRun);
      const purged = await tidyDocumentImports(ctx.pool, ctx.dryRun);
      if (ctx.dryRun)
        return { summary: `créerait ${plural(documents.length, "tâche « Renouveler »", "tâches « Renouveler »")}`, itemIds: documents };
      return documents.length
        ? { summary: plural(documents.length, "tâche « Renouveler » créée", "tâches « Renouveler » créées"), itemIds: documents }
        : {
            status: "skipped",
            summary: `aucun document à renouveler${purged ? ` (${plural(purged, "ancien import effacé", "anciens imports effacés")})` : ""}`,
          };
    },
  },

  "rappels-vaccins": {
    async onSchedule(ctx) {
      const vaccines = await createVaccineTasks(ctx.pool, ctx.today, ctx.actor, ctx.dryRun);
      if (ctx.dryRun) return { summary: `créerait ${plural(vaccines.length, "tâche", "tâches")} de rappel` };
      return vaccines.length
        ? { summary: `${plural(vaccines.length, "rappel de vaccin à prévoir", "rappels de vaccin à prévoir")}` }
        : { status: "skipped", summary: "aucun rappel de vaccin dans les 30 jours" };
    },
  },

  "consentements-bancaires": {
    async onSchedule(ctx) {
      const tasks = await createConsentTasks(ctx.pool, ctx.today, ctx.actor, ctx.dryRun);
      if (ctx.dryRun) return { summary: `créerait ${plural(tasks.length, "tâche", "tâches")} d'accès bancaire` };
      return tasks.length
        ? { summary: `${plural(tasks.length, "accès bancaire à renouveler", "accès bancaires à renouveler")}` }
        : { status: "skipped", summary: "aucun accès bancaire à renouveler dans les 14 jours" };
    },
  },

  "revue-mensuelle-finances": {
    async onSchedule(ctx) {
      const task = await createMonthlyReviewTask(ctx.pool, ctx.today, ctx.actor, ctx.dryRun);
      if (ctx.dryRun) return { summary: task ? "créerait la tâche de revue du mois écoulé" : "rien à créer aujourd'hui" };
      return task
        ? { summary: "revue du mois écoulé à faire" }
        : { status: "skipped", summary: "revue déjà prévue, ou pas encore le moment" };
    },
  },

  "rappels-fiscaux": {
    async onSchedule(ctx) {
      const tasks = await createFiscalTasks(ctx.pool, ctx.today, ctx.actor, ctx.dryRun);
      if (ctx.dryRun) return { summary: `créerait ${plural(tasks.length, "rappel fiscal", "rappels fiscaux")}` };
      return tasks.length
        ? { summary: `${plural(tasks.length, "rappel fiscal", "rappels fiscaux")}` }
        : { status: "skipped", summary: "aucun rappel fiscal à cette date" };
    },
  },

  // ── Lot 5 · Sport et journal (ADR 0028, 0029) : ni nom de séance, ni mesure, ni texte dans le journal. ──

  "seance-enregistree": {
    async onEvent(ctx) {
      const { event, client } = ctx;
      if (event.type !== "sport.workout_recorded" || !event.itemId) return null;
      if (ctx.dryRun) return { summary: "noterait records, médailles et objectifs de la séance", itemIds: [event.itemId] };
      const outcome = await afterWorkoutRecorded(client, event.itemId, ctx.actor, ctx.now, false);
      const parts = [
        outcome.records.length ? plural(outcome.records.length, "record", "records") : "",
        outcome.medals.length ? plural(outcome.medals.length, "médaille", "médailles") : "",
        outcome.goals.length ? plural(outcome.goals.length, "objectif atteint", "objectifs atteints") : "",
      ].filter(Boolean);
      return parts.length
        ? { summary: parts.join(", "), itemIds: [event.itemId, ...outcome.goals] }
        : { status: "skipped", summary: "séance notée, rien de nouveau à fêter", itemIds: [event.itemId] };
    },
  },

  "conseil-apres-seance": {
    async onEvent(ctx) {
      const { event } = ctx;
      if (event.type !== "sport.workout_recorded" || !event.itemId) return null;
      const outcome = await adviceAfterWorkout(ctx.pool, ctx.deps.ai, event.itemId, ctx.actor, ctx.now, ctx.dryRun);
      // Le journal dit seulement si le conseil a été réécrit : jamais son texte ni un chiffre de la séance.
      if (!outcome.written) return { status: "skipped", summary: outcome.reason ?? "rien à réécrire", itemIds: [event.itemId] };
      return { summary: ctx.dryRun ? "réécrirait le conseil par IA" : "conseil par IA réécrit", itemIds: [event.itemId] };
    },
  },

  "seance-adaptee": {
    wakeOn: (event) => event.type === "health.metrics_received",
    async onSchedule(ctx) {
      const result = await checkReadiness(ctx.pool, ctx.deps.ai.keyring, ctx.today, ctx.dryRun);
      if (result.skipped) return { status: "skipped", summary: result.skipped };
      if (ctx.dryRun) return { summary: result.notified ? "proposerait la version allégée" : "ne proposerait rien aujourd'hui" };
      // Le journal dit seulement s'il y a eu une proposition : la forme du jour reste dans sport_readiness.
      return result.notified ? { summary: "version allégée proposée" } : { status: "skipped", summary: "rien à proposer aujourd'hui" };
    },
  },

  "entretien-du-materiel": {
    async onSchedule(ctx) {
      const result = await maintenanceTasks(ctx.pool, ctx.today, ctx.actor, ctx.dryRun);
      if (ctx.dryRun)
        return { summary: `créerait ${plural(result.created.length, "rappel", "rappels")} d'entretien`, details: result.created };
      const parts = [
        result.created.length ? plural(result.created.length, "rappel d'entretien créé", "rappels d'entretien créés") : "",
        result.done ? plural(result.done, "entretien noté fait", "entretiens notés faits") : "",
      ].filter(Boolean);
      return parts.length
        ? { summary: parts.join(", "), itemIds: result.created }
        : { status: "skipped", summary: "aucun entretien à prévoir" };
    },
  },

  "courses-strava-a-garder": {
    async onSchedule(ctx) {
      const result = await remindUnkeptRuns(ctx.pool, ctx.now, ctx.today, ctx.dryRun);
      if (result.skipped) return { status: "skipped", summary: result.skipped };
      if (ctx.dryRun) return { summary: result.notified ? "rappellerait d'exporter une course" : "ne rappellerait rien aujourd'hui" };
      // Le journal dit seulement s'il y a eu un rappel : ni nombre ni course (rien du cache Strava ne se garde).
      return result.notified ? { summary: "rappel envoyé" } : { status: "skipped", summary: "rien à rappeler aujourd'hui" };
    },
  },

  "veille-legale-manquante": {
    async onSchedule(ctx) {
      const result = await remindMissingLegalReview(ctx.pool, ctx.today, ctx.dryRun);
      if (ctx.dryRun) return { summary: result.notified ? "rappellerait le contrôle de janvier" : "ne rappellerait rien aujourd'hui" };
      return result.notified ? { summary: "rappel envoyé" } : { status: "skipped", summary: "rien à rappeler aujourd'hui" };
    },
  },

  "habitudes-automatiques": {
    wakeOn: (event) => event.type === "sport.workout_recorded" || event.type === "health.metrics_received",
    async onSchedule(ctx) {
      const checked = await autoHabits(ctx.pool, ctx.deps.ai.keyring, ctx.today, ctx.actor, ctx.dryRun);
      if (ctx.dryRun) return { summary: "cocherait les habitudes dont la règle est remplie" };
      return checked
        ? { summary: plural(checked, "habitude cochée seule", "habitudes cochées seules") }
        : { status: "skipped", summary: "aucune habitude à cocher" };
    },
  },

  "journal-du-soir": {
    async onSchedule(ctx) {
      const result = await eveningJournal(ctx.pool, ctx.deps.ai.keyring, ctx.today, ctx.actor, ctx.dryRun);
      if (ctx.dryRun)
        return { summary: result.notified ? "noterait la journée et t'inviterait à écrire" : "noterait la journée (déjà écrite)" };
      return { summary: result.notified ? "journée notée, invitation envoyée" : "journée notée" };
    },
  },

  // ── Lot 6 · Mémoire de vie (ADR 0030, 0031) ───────────────────────────

  "reservation-rangee": {
    async onEvent(ctx) {
      const { event, client } = ctx;
      if (event.type !== "mail.triaged" || event.payload.type !== "billet" || !event.itemId) return null;
      if (ctx.dryRun) return { summary: "mettrait la réservation en file de lecture", itemIds: [event.itemId] };
      return (await queueBookingFromEvent(client, event, ctx.now))
        ? { summary: "1 réservation à lire", itemIds: [event.itemId] }
        : { status: "skipped", summary: "mail ancien ou déjà en file", itemIds: [event.itemId] };
    },
    async onSchedule(ctx) {
      const run = await readBookings(ctx.pool, ctx.deps.ai, ctx.actor, ctx.dryRun);
      if (ctx.dryRun) return { summary: `lirait ${plural(run.waiting, "réservation", "réservations")} avec Claude Haiku` };
      const parts = [
        run.proposed.length ? plural(run.proposed.length, "billet proposé", "billets proposés") : "",
        run.notBooking ? plural(run.notBooking, "mail sans billet", "mails sans billet") : "",
        run.failed ? plural(run.failed, "lecture à refaire", "lectures à refaire") : "",
        run.waiting ? plural(run.waiting, "réservation en attente de l'IA", "réservations en attente de l'IA") : "",
      ].filter(Boolean);
      return parts.length
        ? { summary: parts.join(", "), itemIds: run.proposed }
        : { status: "skipped", summary: "aucune réservation à lire" };
    },
  },

  "trophees-automatiques": {
    async onEvent(ctx) {
      const won = await trophyFromEvent(ctx.client, ctx.event, ctx.actor, ctx.today, ctx.dryRun);
      if (!won) return null;
      if (ctx.dryRun) return { summary: "gagnerait 1 trophée", details: [won.award.title] };
      return { summary: "1 trophée gagné", itemIds: won.trophyId ? [won.trophyId] : [] };
    },
    async onSchedule(ctx) {
      const sweep = await trophySweep(ctx.pool, ctx.actor, ctx.today, ctx.dryRun);
      const parts = [
        sweep.visits ? plural(sweep.visits, "voyage mis sur la carte", "voyages mis sur la carte") : "",
        sweep.goals ? plural(sweep.goals, "objectif de l'année atteint", "objectifs de l'année atteints") : "",
        sweep.awarded.length ? plural(sweep.awarded.length, "trophée gagné", "trophées gagnés") : "",
      ].filter(Boolean);
      if (ctx.dryRun) return { summary: parts.length ? `ferait : ${parts.join(", ")}` : "rien à faire", details: sweep.awarded };
      return parts.length ? { summary: parts.join(", ") } : { status: "skipped", summary: "aucun trophée nouveau" };
    },
  },

  "idee-du-mois": {
    async onSchedule(ctx) {
      const run = await monthlyIdea(ctx.pool, ctx.deps.ai, ctx.actor, ctx.today, ctx.dryRun);
      if (!run.proposed) return { status: "skipped", summary: run.reason ?? "rien à proposer" };
      if (ctx.dryRun) return { summary: "proposerait une ligne de la bucket list (Claude Haiku)" };
      return { summary: run.source === "claude" ? "idée du mois proposée par Claude" : "idée du mois choisie par SYLAS" };
    },
  },

  "recap-annuel": {
    async onSchedule(ctx) {
      const run = await yearRecap(ctx.pool, ctx.deps.ai, ctx.actor, ctx.today, ctx.dryRun);
      if (run.year === null) return { status: "skipped", summary: run.reason ?? "rien à calculer" };
      if (ctx.dryRun) return { summary: `calculerait le récap de ${run.year}` };
      return { summary: `récap de ${run.year} calculé${run.source === "claude" ? ", cadre proposé par Claude" : ""}` };
    },
  },

  "carnet-de-voyage": {
    async onSchedule(ctx) {
      const run = await travelJournals(ctx.pool, ctx.deps.ai, ctx.actor, ctx.today, ctx.dryRun);
      const parts = [
        run.written.length
          ? plural(run.written.length, ctx.dryRun ? "carnet à écrire" : "carnet écrit", ctx.dryRun ? "carnets à écrire" : "carnets écrits")
          : "",
        run.waiting ? plural(run.waiting, "voyage attend ses photos", "voyages attendent leurs photos") : "",
        run.skipped ? plural(run.skipped, "voyage sans matière", "voyages sans matière") : "",
      ].filter(Boolean);
      if (ctx.dryRun) return { summary: parts.length ? parts.join(", ") : "aucun voyage fini sans carnet", details: run.written };
      return run.written.length
        ? { summary: parts.join(", ") }
        : { status: "skipped", summary: parts.join(", ") || "aucun voyage fini sans carnet" };
    },
  },

  // ── Lot 7 · Notes et Homestead (ADR 0032, 0033) ────────────────────────

  "compte-rendu-reunion": {
    async onEvent(ctx) {
      // Le mémo est déjà en file (receiveMemo) : l'événement ne fait que réveiller la règle.
      if (ctx.event.type !== "note.memo_received" || !ctx.event.itemId) return null;
      return { summary: ctx.dryRun ? "rédigerait le compte rendu du mémo" : "1 mémo à résumer", itemIds: [ctx.event.itemId] };
    },
    async onSchedule(ctx) {
      const run = await summarizeMemos(ctx.pool, ctx.deps.ai, ctx.actor, ctx.today, ctx.dryRun);
      if (ctx.dryRun) return { summary: `résumerait ${plural(run.waiting, "mémo", "mémos")} avec Claude Sonnet` };
      const parts = [
        run.summarized.length ? plural(run.summarized.length, "compte rendu rédigé", "comptes rendus rédigés") : "",
        run.proposals ? plural(run.proposals, "tâche proposée", "tâches proposées") : "",
        run.failed ? plural(run.failed, "mémo sans compte rendu", "mémos sans compte rendu") : "",
        run.waiting ? plural(run.waiting, "mémo en attente de l'IA", "mémos en attente de l'IA") : "",
      ].filter(Boolean);
      return parts.length ? { summary: parts.join(", "), itemIds: run.summarized } : { status: "skipped", summary: "aucun mémo à résumer" };
    },
  },

  "annonces-terrain": {
    async onEvent(ctx) {
      const { event, client } = ctx;
      if (event.type !== "mail.triaged" || !event.itemId) return null;
      if (ctx.dryRun) return null;
      return (await queueLandFromEvent(client, event, ctx.now))
        ? { summary: "1 alerte immobilière à lire", itemIds: [event.itemId] }
        : null;
    },
    async onSchedule(ctx) {
      const run = await readLandAlerts(ctx.pool, ctx.deps.ai, ctx.actor, ctx.dryRun);
      if (ctx.dryRun) return { summary: `lirait ${plural(run.waiting, "alerte", "alertes")} avec Claude Haiku` };
      const parts = [
        run.listings.length ? plural(run.listings.length, "nouvelle annonce", "nouvelles annonces") : "",
        run.existing ? plural(run.existing, "annonce déjà connue", "annonces déjà connues") : "",
        run.failed ? plural(run.failed, "lecture à refaire", "lectures à refaire") : "",
        run.waiting ? plural(run.waiting, "alerte en attente de l'IA", "alertes en attente de l'IA") : "",
      ].filter(Boolean);
      return parts.length ? { summary: parts.join(", "), itemIds: run.listings } : { status: "skipped", summary: "aucune alerte à lire" };
    },
  },

  "calendrier-potager": {
    async onSchedule(ctx) {
      const { reminders, created } = await gardenCalendar(ctx.pool, ctx.actor, ctx.today, ctx.dryRun);
      const details = reminders.map((r) => `${GARDEN_ACTIONS[r.action].verb} : ${r.plants.join(", ")}`);
      if (ctx.dryRun)
        return {
          summary: created.length ? plural(created.length, "rappel à créer", "rappels à créer") : "rien de nouveau ce mois-ci",
          details,
        };
      return created.length
        ? {
            summary: plural(created.length, "rappel du potager", "rappels du potager"),
            itemIds: created.flatMap((r) => (r.taskId ? [r.taskId] : [])),
          }
        : { status: "skipped", summary: reminders.length ? "rappels du mois déjà faits" : "rien à semer, planter ou récolter ce mois-ci" };
    },
  },

  "soiree-streameo": {
    wakeOn: (event) => event.type === "media.playback_started" || event.type === "media.playback_finished",
    async onSchedule(ctx) {
      const run = await movieEvening(ctx.pool, ctx.deps.ai.keyring, ctx.actor, ctx.now, ctx.dryRun, ctx.deps.home);
      if (run.skipped) return { status: "skipped", summary: run.skipped };
      if (!run.applied.length) return { status: "skipped", summary: "aucun film lancé ou fini à l'instant" };
      const what = run.applied.includes("start") ? "scène de la soirée posée" : "scène de fin de film posée";
      return { summary: ctx.dryRun ? `poserait la ${what.replace(" posée", "")}` : what };
    },
  },

  "trouvailles-homestead": {
    wakeOn: (event) => event.type === "homestead.find_captured" || event.type === "import.notion_finds_completed",
    async onSchedule(ctx) {
      const run = await processFinds(ctx.pool, ctx.deps.ai, ctx.actor, ctx.dryRun, ctx.deps.linkPreview);
      if (ctx.dryRun)
        return {
          summary: run.planned ? plural(run.planned, "trouvaille à préparer", "trouvailles à préparer") : "aucune trouvaille à préparer",
        };
      const parts = [
        run.previews ? plural(run.previews, "aperçu de lien", "aperçus de lien") : "",
        run.proposals.length ? plural(run.proposals.length, "rangement proposé", "rangements proposés") : "",
        run.previewFailures ? plural(run.previewFailures, "lien illisible", "liens illisibles") : "",
        run.failed ? plural(run.failed, "proposition à refaire", "propositions à refaire") : "",
        run.waiting ? plural(run.waiting, "trouvaille en attente de l'IA", "trouvailles en attente de l'IA") : "",
      ].filter(Boolean);
      return parts.length
        ? { summary: parts.join(", "), itemIds: run.proposals }
        : { status: "skipped", summary: "aucune trouvaille à préparer" };
    },
  },

  "genres-livres": {
    wakeOn: (event) => event.type === "inventory.book_added" || event.type === "import.notion_inventory_completed",
    async onSchedule(ctx) {
      const run = await proposeGenres(ctx.pool, ctx.deps.ai, ctx.actor, ctx.dryRun, ctx.deps.books);
      if (ctx.dryRun)
        return { summary: run.planned ? plural(run.planned, "livre sans genre", "livres sans genre") : "aucun livre sans genre" };
      const proposed = run.fromOpenLibrary + run.fromClaude.length;
      const parts = [
        proposed ? plural(proposed, "genre proposé", "genres proposés") : "",
        run.failed ? plural(run.failed, "genre à redemander", "genres à redemander") : "",
        run.waiting ? plural(run.waiting, "livre en attente de l'IA", "livres en attente de l'IA") : "",
      ].filter(Boolean);
      return parts.length
        ? { summary: parts.join(", "), itemIds: run.fromClaude }
        : { status: "skipped", summary: "aucun livre sans genre" };
    },
  },

  "entretien-homestead": {
    wakeOn: (event) => event.type === "home.synced",
    async onSchedule(ctx) {
      const run = await homesteadMaintenance(ctx.pool, ctx.deps.ai.keyring, ctx.actor, ctx.today, ctx.dryRun, ctx.deps.home?.create);
      if (ctx.dryRun)
        return {
          summary: run.planned.length ? plural(run.planned.length, "entretien à lancer", "entretiens à lancer") : "aucun entretien dû",
          details: run.planned,
        };
      const parts = [
        run.tasks.length ? plural(run.tasks.length, "tâche d'entretien", "tâches d'entretien") : null,
        run.notified ? plural(run.notified, "notification", "notifications") : null,
        run.services ? plural(run.services, "geste de Home Assistant", "gestes de Home Assistant") : null,
        run.failures.length ? plural(run.failures.length, "entretien en échec", "entretiens en échec") : null,
      ].filter(Boolean);
      if (!parts.length) return { status: "skipped", summary: "aucun entretien dû" };
      return { summary: parts.join(", "), details: run.failures };
    },
  },

  "mode-absence": {
    wakeOn: (event) => event.type === "home.away_planned",
    async onSchedule(ctx) {
      const run = await awayMode(ctx.pool, ctx.deps.ai.keyring, ctx.actor, ctx.today, ctx.dryRun, ctx.deps.home);
      const parts = [
        run.proposed.length ? plural(run.proposed.length, "voyage proposé", "voyages proposés") : null,
        run.replies ? plural(run.replies, "réponse automatique posée", "réponses automatiques posées") : null,
        run.scenes ? plural(run.scenes, "scène posée", "scènes posées") : null,
        run.failures.length ? plural(run.failures.length, "étape en échec", "étapes en échec") : null,
      ].filter(Boolean);
      if (!parts.length) return { status: "skipped", summary: "aucun voyage en vue" };
      return { summary: parts.join(", "), details: ctx.dryRun ? run.proposed : run.failures };
    },
  },

  "atlas-depot-recu": {
    async onEvent(ctx) {
      if (ctx.event.type !== "travel.import_deposited" || !(ctx.event.payload as { pending?: boolean }).pending) return null;
      await depositReceived(ctx.client, ctx.actor, ctx.dryRun);
      return { summary: "export en attente signalé" };
    },
  },

  "atlas-avant-depart": {
    async onSchedule(ctx) {
      const run = await departureReminders(ctx.pool, ctx.actor, ctx.today, ctx.dryRun);
      if (ctx.dryRun) {
        return {
          summary: run.details.length ? plural(run.details.length, "départ à signaler", "départs à signaler") : "aucun départ à signaler",
          details: run.details,
        };
      }
      return run.notified.length
        ? { summary: plural(run.notified.length, "départ signalé", "départs signalés"), itemIds: run.notified }
        : { status: "skipped", summary: "aucun départ dans la semaine avec une personne du carnet sur place" };
    },
  },

  "atlas-apres-retour": {
    async onSchedule(ctx) {
      const run = await returnReminders(ctx.pool, ctx.actor, ctx.today, ctx.dryRun);
      if (run.unused) return { status: "skipped", summary: "aucun import Pin Traveler : rien à rappeler" };
      if (ctx.dryRun) {
        return {
          summary: run.details.length ? plural(run.details.length, "retour à signaler", "retours à signaler") : "aucun retour récent",
          details: run.details,
        };
      }
      return run.notified.length
        ? { summary: plural(run.notified.length, "retour signalé", "retours signalés"), itemIds: run.notified }
        : { status: "skipped", summary: "aucun nouveau retour dans la semaine" };
    },
  },

  "atlas-a-relire": {
    async onSchedule(ctx) {
      const run = await backlogReminder(ctx.pool, ctx.actor, ctx.today, ctx.dryRun);
      if (!run.parts.length) return { status: "skipped", summary: "rien en attente dans l'atlas" };
      if (ctx.dryRun) return { summary: run.parts.join(", ") };
      return run.notified ? { summary: run.parts.join(", ") } : { status: "skipped", summary: "déjà rappelé ce mois-ci" };
    },
  },

  "fin-de-garantie": {
    async onSchedule(ctx) {
      const run = await warrantyReminders(ctx.pool, ctx.actor, ctx.today, ctx.dryRun);
      if (ctx.dryRun) {
        return {
          summary: run.objects.length
            ? plural(run.objects.length, "garantie à rappeler", "garanties à rappeler")
            : "aucune garantie qui finit",
          details: run.objects,
        };
      }
      return run.created.length
        ? { summary: plural(run.created.length, "garantie qui finit", "garanties qui finissent"), itemIds: run.created }
        : { status: "skipped", summary: "aucune garantie qui finit dans les 30 jours" };
    },
  },

  "point-de-fin-de-journee": {
    async onSchedule(ctx) {
      const pending = pendingReview(await listDayReview(ctx.pool, ctx.today));
      if (!pending.length) return { status: "skipped", summary: "aucune tâche d'aujourd'hui à confirmer" };
      const summary = plural(pending.length, "tâche d'aujourd'hui à confirmer", "tâches d'aujourd'hui à confirmer");
      if (ctx.dryRun) return { summary, details: pending.map((t) => t.title) };
      // Sans titre de tâche, comme les autres notifications ; une seule par jour.
      await notify(ctx.pool, {
        level: "info",
        title: `${summary[0]!.toUpperCase()}${summary.slice(1)}`,
        body: "Dis pour chacune si elle est faite, ou reporte-la.",
        href: "/#fin-de-journee",
        source: ctx.actor,
        dedupeKey: `fin-de-journee-${ctx.today}`,
        push: true,
      });
      return { summary, itemIds: pending.map((t) => t.id) };
    },
  },
  "prets-en-retard": {
    async onSchedule(ctx) {
      const run = await overdueLoanReminders(ctx.pool, ctx.actor, ctx.today, ctx.dryRun);
      if (ctx.dryRun) {
        return {
          summary: run.loans.length ? plural(run.loans.length, "prêt en retard", "prêts en retard") : "aucun prêt en retard",
          details: run.loans,
        };
      }
      return run.notified.length
        ? { summary: plural(run.notified.length, "prêt en retard signalé", "prêts en retard signalés"), itemIds: run.notified }
        : { status: "skipped", summary: "aucun nouveau prêt en retard" };
    },
  },
};

function localTimeOf(date: Date): string {
  return new Intl.DateTimeFormat("fr-BE", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "Europe/Brussels" }).format(
    date,
  );
}

/**
 * « Semaine planifiée » : les tâches les plus urgentes sans créneau, placées
 * dans les trous de la semaine qui commence (au plus 8, 3 par jour). Une
 * tâche qui a déjà une proposition ouverte n'est pas reproposée.
 */
async function planWeek(pool: Pool, now: Date, today: string): Promise<{ taskId: string; start: Date; minutes: number }[]> {
  const proposed = new Set(
    (
      await pool.query<{ task_id: string }>(
        `SELECT payload->>'taskId' AS task_id FROM ai_proposals WHERE kind = 'plan_task' AND status = 'proposed'`,
      )
    ).rows.map((r) => r.task_id),
  );
  const tasks = (await listSchedulableTasks(pool, today, 30))
    .filter((t) => !proposed.has(t.id) && (t.status === "todo" || t.status === "in_progress"))
    .slice(0, 8);
  if (!tasks.length) return [];
  const from = addDays(today, 1);
  const busy = (await listOccurrences(pool, startOfLocalDay(from), startOfLocalDay(addDays(from, 7)))).filter(
    (o) => !o.allDay && o.status !== "cancelled",
  );
  const slots = freeSlots({ busy, from, days: 7, now, minMinutes: 30 });
  const placed = placeTasks(
    tasks.map((t) => ({ id: t.id, minutes: t.estimateMinutes ?? 60 })),
    slots,
    { maxPerDay: 3, dayOf: (d) => localDate(d) },
  );
  return placed.map((p) => ({ taskId: p.taskId, start: p.start, minutes: Math.round((p.end.getTime() - p.start.getTime()) / 60_000) }));
}
