import Link from "next/link";
import { Empty, Orb, Panel } from "@/components/hud";
import { MarkAllRead } from "@/components/notifications/mark-all-read";
import { formatAgo, formatDay, formatDayLong, formatTime } from "@/components/format";
import { ListenButton } from "@/components/assistant/chat";
import { ProposalCard } from "@/components/assistant/proposal-card";
import { MailList } from "@/components/mail/mail-list";
import { CaptureBar } from "@/components/today/capture-bar";
import { FoldPanel } from "@/components/fold-panel";
import { TaskList } from "@/components/tasks/task-list";
import { SlotList } from "@/components/health/slots";
import { HabitChecklist } from "@/components/journal/journal-forms";
import { PendingWorkoutActions } from "@/components/sport/workout-forms";
import { toTaskItem } from "@/components/tasks/to-item";
import { DayFeed } from "@/components/today/day-feed";
import { feedFiche, meetingUrl, sortFeed, type FeedEntry } from "@/lib/today-feed";
import { NextUp } from "@/components/today/next-up";
import { NextTrip } from "@/components/today/next-trip";
import { openFocusSession } from "@/domains/tasks/focus";
import { TodayFrame } from "@/components/today/today-frame";
import { ProjectsPanel } from "@/components/today/projects";
import { WeekPanel } from "@/components/today/week";
import { FinancesPanel } from "@/components/today/finances";
import { SportViews } from "@/components/today/sport-views";
import { acceptedOverlaps, dismissedOverlapSuggestions, flexibleEvents } from "@/domains/calendar/overlaps";
import { eventsWithSyncTrouble } from "@/domains/calendar/outbox";
import { slotKey } from "@/lib/overlaps";
import type { HealthView } from "@/components/today/health-grid";
import { HEALTH_TILES, healthFrom, healthTiles } from "@/lib/health-tiles";
import { metricCoverage, readMetric, readSleepHours } from "@/domains/health/metrics";
import { audit } from "@/lib/audit/audit";
import { isRecentAuth } from "@/lib/auth/owner";
import { RECENT_AUTH_SECONDS } from "@/lib/auth/config";
import { addDays, daysBetween, localDate, localTime, startOfLocalDay, startOfWeek, zonedTimeToInstant } from "@/lib/time";
import {
  briefingHighlights,
  conflictSuggestion,
  habitForEvent,
  listenMinutes,
  spokenTime,
  MOMENTS,
  momentGreeting,
  momentOf,
  nextUp,
  weekOverview,
  type MoveLock,
  sportSeries,
  type Moment,
  type UpcomingItem,
} from "@/lib/today";
import { listOccurrences, type OccurrenceView } from "@/domains/calendar/events";
import { listCategories } from "@/domains/tasks/categories";
import { countTaskViews, listTasks, tasksPlannedIn, type Task } from "@/domains/tasks/tasks";
import { listContexts } from "@/lib/contexts/contexts";
import { listNotifications } from "@/lib/notifications/notifications";
import { listModules } from "@/lib/modules/settings";
import { getAiSettings } from "@/ai/settings";
import { getBriefing } from "@/domains/assistant/briefings";
import { listProposals, pendingProposalCount } from "@/domains/assistant/proposals";
import { dismissedRemarks } from "@/domains/assistant/remarks";
import { fetchWeather, weatherSentence } from "@/domains/assistant/weather";
import { mailsDueOn, countMailViews, topMails } from "@/domains/mail/inbox";
import { listOpenParcels } from "@/domains/mail/parcels";
import { hubCounts, listHubApps } from "@/domains/hub/hub";
import { listPeople } from "@/domains/crm/people";
import { listQueue } from "@/domains/crm/completion";
import { CompletionQueue } from "@/components/crm/completion-queue";
import { countExpiringDocuments, documentsToRenew } from "@/domains/documents/documents";
import { daySchedule } from "@/domains/health/intakes";
import { formatSlot } from "@/domains/health/format";
import { countOpenShopping } from "@/domains/health/shopping";
import { listBudgets, monthBudget, overspent } from "@/domains/finances/overview";
import { listAllowanceCaps, listAllowances } from "@/domains/business/business";
import { ALLOWANCE_LABELS, allowanceProgress } from "@/domains/business/format";
import { todayFinance, type TodayFinance } from "@/domains/finances/today";
import { monthOf } from "@/domains/finances/format";
import { describeFrequency, describeStreak } from "@/domains/journal/format";
import { isWritten } from "@/domains/journal/entries";
import { linkedHabits } from "@/domains/calendar/event-links";
import { habitBoard } from "@/domains/journal/habits";
import { READINESS_LABELS, READINESS_REASON_LABELS, readinessSuggestsLight } from "@/domains/sport/readiness";
import { getReadiness } from "@/domains/sport/readiness-store";
import { rotationState, workoutFacts } from "@/domains/sport/workouts";
import { getMonthlyIdea } from "@/domains/halloffame/ideas";
import { lifeTimeline } from "@/domains/halloffame/timeline";
import { hallBand } from "@/lib/hall-band";
import { HallBand } from "@/components/today/hall-band";
import { FicheButton, FicheHost } from "@/components/today/fiche-dialog";
import { countdown } from "@/domains/travel/format";
import { listTrips } from "@/domains/travel/trips";
import { quoteOfDay } from "@/domains/notes/quotes";
import { GARDEN_ACTIONS, MONTHS, gardenWork } from "@/domains/homestead/format";
import { listListings } from "@/domains/homestead/land";
import { listPlants } from "@/domains/homestead/plants";
import { warrantyState } from "@/domains/inventory/format";
import { listLoans } from "@/domains/inventory/loans";
import { listObjects } from "@/domains/inventory/objects";
import { weatherBaseUrl } from "@/lib/env";
import { listConnectors } from "@/connectors/store";
import { NudgeButton, PossibleReplyCard } from "@/components/mail/followups";
import { toPossibleView } from "@/components/mail/followup-view";
import { listFollowups } from "@/domains/mail/followups";
import { possibleReplies } from "@/domains/mail/followup-elsewhere";
import { getKeyring, getLogger, getPool, getTrainSource } from "@/server/runtime";
import { listSlackWaiting } from "@/domains/mail/slack";
import { SlackWaitingActions } from "@/components/today/slack-waiting";
import { PrepareMessage } from "@/components/today/prepare-message";
import { RemarkActions } from "@/components/today/remark-actions";
import { ageLabel, ageTone, followUpText, loanReminderText } from "@/lib/today-panels";
import { Suspense } from "react";
import { getHomeStation, listTrainRoutes, trainBoards, trainsToAppointments } from "@/domains/travel/trains";
import { AwaitAppointmentTrains, AwaitTrainBoards } from "@/components/travel/train-board";
import { buildProjectCards, loadMetricHistory, loadPilotage } from "@/server/project-cards";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Aujourd'hui" };

const eventHref = (o: OccurrenceView) =>
  o.recurring ? `/agenda/evenements/${o.eventId}?occurrence=${o.start.toISOString()}` : `/agenda/evenements/${o.eventId}`;

/**
 * Une ligne d'« À savoir » : sa sorte, son texte, et l'action qui mène à SA source (plan unique 11) —
 * la fiche du contact, le colis, le document, l'objet prêté, le budget ou le plafond. `external` : un
 * lien de suivi chez le transporteur ; `prepare` : une relance préparée, jamais envoyée.
 */
type Fact = {
  kind: string;
  text: string;
  href: string;
  action: string;
  tone?: "critical" | "warning";
  external?: boolean;
  prepare?: { title: string; text: string };
  /** Plan unique 19 : la ligne ouvre une fiche (`anniversaire:<id>`) plutôt qu'une page. */
  fiche?: string;
};

/**
 * Aujourd'hui (lot 14B) : la page d'accueil, organisée par moment de la journée.
 * En haut, la prochaine chose et le bloc du moment (briefing et météo le matin,
 * « en ce moment » la journée, bilan et demain le soir) ; puis le fil de la
 * journée, la santé et le sport, ce qui attend une réponse ; à droite ce qu'il
 * faut savoir, les habitudes et les tâches ; en pleine largeur la semaine, les
 * finances, les projets et le Hall of Fame. Uniquement des données réelles :
 * un bloc dont le module est éteint disparaît, une donnée pas encore branchée
 * le dit. L'état de la machine (santé, journal, connecteurs) vit dans
 * Réglages › Système.
 */
export default async function TodayPage({ searchParams }: { searchParams: Promise<{ moment?: string; casquette?: string }> }) {
  const session = await requireOwnerPage();
  const params = await searchParams;
  const pool = getPool();
  const now = new Date();
  const today = localDate(now);
  const tomorrow = addDays(today, 1);
  const monday = startOfWeek(today);
  const sunday = addDays(monday, 6);
  const [notifications, contexts, modules, connectors, categories, todayEvents, weekEvents, tomorrowEvents, taskCounts, aiSettings] =
    await Promise.all([
      listNotifications(pool, { unreadOnly: true, limit: 5 }),
      listContexts(pool),
      listModules(pool),
      listConnectors(pool),
      listCategories(pool),
      listOccurrences(pool, startOfLocalDay(today), startOfLocalDay(tomorrow)),
      listOccurrences(pool, startOfLocalDay(monday), startOfLocalDay(addDays(monday, 7))),
      listOccurrences(pool, startOfLocalDay(tomorrow), startOfLocalDay(addDays(tomorrow, 1))),
      countTaskViews(pool, today),
      getAiSettings(pool),
    ]);
  const on = (id: string) => modules.find((m) => m.id === id)?.enabled ?? false;
  const agendaOn = on("agenda");
  const tasksOn = on("taches");
  const mailsOn = on("mails");
  const messagesOn = on("messages");
  const assistantOn = on("assistant");
  const hubOn = on("mega-hub");
  const crmOn = on("crm");
  const healthOn = on("sante");
  const documentsOn = on("documents");
  const financesOn = on("finances");
  const sportOn = on("sport");
  const journalOn = on("journal");
  const travelOn = on("voyages");
  const hallOn = on("hall-of-fame");
  const notesOn = on("notes");
  const homesteadOn = on("homestead");
  const inventoryOn = on("inventaire");

  // Chaque bloc ne lit que si son module est actif (la météo, gratuite, attend 3 s au plus).
  const [openTasks, waitingTasks, doneTasks, briefing, weather, proposals, mails, mailCounts, parcels, hub, hubApps] = await Promise.all([
    tasksOn ? listTasks(pool, { view: "contextes", today, limit: 500 }) : [],
    tasksOn ? listTasks(pool, { view: "en-attente", today, limit: 8 }) : [],
    tasksOn ? listTasks(pool, { view: "faites", today, limit: 200 }) : [],
    assistantOn ? getBriefing(pool, "morning", today) : null,
    assistantOn ? fetchWeather(aiSettings.weather, { baseUrl: weatherBaseUrl() }) : null,
    assistantOn ? listProposals(pool, { status: "proposed", limit: 3 }) : [],
    mailsOn ? topMails(pool, 3) : [],
    mailsOn ? countMailViews(pool) : null,
    mailsOn ? listOpenParcels(pool, today) : [],
    hubOn ? hubCounts(pool, today) : null,
    hubOn ? listHubApps(pool) : [],
  ]);
  // Les prises se lisent SANS le trousseau : une heure et un nombre, jamais un nom.
  const [slots, birthdays, expiring, shopping, budgets, finance] = await Promise.all([
    healthOn ? daySchedule(pool, today) : [],
    crmOn ? listPeople(pool, { birthdayWithinDays: 14, sort: "birthday" }, now) : [],
    documentsOn ? countExpiringDocuments(pool, today) : null,
    healthOn ? countOpenShopping(pool) : 0,
    financesOn ? listBudgets(pool) : [],
    // Plan unique 27 : la prévision commune, pour le périmètre de la casquette filtrée (sinon Perso).
    todayFinance(pool, today).catch((error: unknown): TodayFinance => {
      getLogger().warn("finances sur Aujourd'hui illisibles", { error: error instanceof Error ? error.name : "inconnue" });
      return { state: "error" };
    }),
  ]);
  // V7 08B : quelques questions du jour sur les contacts (la même file que sur les fiches : une réponse vaut partout).
  const contactQuestions = crmOn
    ? await listQueue(pool, { filter: "questions", questionsOnly: true, limit: 3 }, now).catch((error: unknown) => {
        getLogger().warn("questions « À compléter » illisibles", { error: error instanceof Error ? error.name : "inconnue" });
        return null;
      })
    : null;
  // Mails à échéance aujourd'hui pour le fil (plan unique 10).
  const dueMails = mailsOn ? await mailsDueOn(pool, today) : [];
  const [rotation, readiness, workoutDays, habits, written] = await Promise.all([
    sportOn ? rotationState(pool, today) : null,
    sportOn ? getReadiness(pool, today) : null,
    // Huit semaines : celle-ci pour les chiffres, toutes pour le petit graphe.
    // Cinq années pleines : la vue « Année » du bloc Santé et sport en montre cinq.
    sportOn ? workoutFacts(pool, { from: `${Number(today.slice(0, 4)) - 4}-01-01`, to: today }) : [],
    journalOn ? habitBoard(pool, today) : [],
    journalOn ? isWritten(pool, today) : true,
  ]);
  // Plan unique 11 : le compteur d'« À valider », les sources précises d'« À savoir » et les remarques écartées.
  const thisYear = Number(today.slice(0, 4));
  const allowancesOn = contexts.some((c) => c.id === "tigerstorm");
  const [proposalCount, renewDocs, dismissed, overspentBudgets, allowanceCaps, allowanceEntries] = await Promise.all([
    assistantOn ? pendingProposalCount(pool) : 0,
    documentsOn && expiring && expiring.expired + expiring.soon > 0 ? documentsToRenew(pool, today) : [],
    dismissedRemarks(pool, today),
    Promise.all(budgets.map(async (b) => ({ name: b.name, lines: overspent(await monthBudget(pool, b.connectorId, monthOf(today))) }))),
    allowancesOn ? listAllowanceCaps(pool) : [],
    allowancesOn ? listAllowances(pool, { from: `${thisYear}-01-01` }) : [],
  ]);
  const [trips, timeline, idea, quote, plants, listings, openLoans, objects] = await Promise.all([
    travelOn ? listTrips(pool, today) : [],
    // Plan unique 17 : le bandeau se compose depuis la frise de vie ; sans le module Voyages, ni voyages ni photos.
    hallOn ? lifeTimeline(pool, { trips: travelOn }, today) : [],
    hallOn ? getMonthlyIdea(pool, today.slice(0, 7)) : null,
    notesOn ? quoteOfDay(pool, today) : null,
    homesteadOn ? listPlants(pool) : [],
    homesteadOn ? listListings(pool) : [],
    inventoryOn ? listLoans(pool, { open: true }) : [],
    inventoryOn ? listObjects(pool) : [],
  ]);

  // Lot 20 : prochains trains des trajets habituels, lus chez iRail pendant que la page s'affiche (Suspense).
  const trainRoutes = travelOn ? await listTrainRoutes(pool) : [];
  // Et, avec une gare de départ, les trains vers les prochains rendez-vous dont le lieu est une gare.
  const homeStation = travelOn ? await getHomeStation(pool) : null;
  // Plan unique 24 : une séance de concentration ouverte se reprend depuis le bouton du haut.
  const focusOngoing = (await openFocusSession(pool)) !== null;
  const trainSource = trainRoutes.length || homeStation ? getTrainSource() : null;
  const trainBoardsLive = trainSource && trainRoutes.length ? trainBoards(pool, trainSource, { results: 2, limit: 3 }) : null;
  const appointmentTrainsLive = trainSource && homeStation ? trainsToAppointments(pool, trainSource) : null;

  const moment: Moment = (MOMENTS as readonly string[]).includes(params.moment ?? "") ? (params.moment as Moment) : momentOf(now);
  const hat = contexts.some((c) => c.id === params.casquette) ? params.casquette! : "";
  const firstName = session.name.split(" ")[0] ?? session.name;

  // ── Tâches ─────────────────────────────────────────────────────────────
  const firstDay = (t: Task) => [t.dueOn, t.plannedOn].filter((d): d is string => Boolean(d)).sort()[0] ?? null;
  const late = openTasks.filter((t) => (firstDay(t) ?? "9999") < today);
  const dueToday = openTasks.filter((t) => firstDay(t) === today);
  const soon = openTasks.filter((t) => {
    const d = firstDay(t);
    return d !== null && d > today && d <= addDays(today, 3);
  });
  // Le panneau Tâches range à part ce qui attend une réponse (plan unique 11) : pas deux fois la même tâche.
  const notWaiting = (t: Task) => t.status !== "waiting";
  const panelLate = late.filter(notWaiting);
  const panelToday = dueToday.filter(notWaiting);
  const panelSoon = soon.filter(notWaiting);
  const doneToday = doneTasks.filter((t) => t.status === "done" && t.completedAt && localDate(t.completedAt) === today);
  const timedToday = openTasks.filter((t) => t.dueTime && (t.dueOn === today || (t.dueOn === null && t.plannedOn === today)));
  const taskStart = (t: Task) => zonedTimeToInstant(today, t.dueTime!);
  const taskEnd = (t: Task) => new Date(taskStart(t).getTime() + (t.estimateMinutes ?? 30) * 60_000);
  const undone = [...late, ...dueToday];

  // ── Fil de la journée et prochaine chose ───────────────────────────────
  // Un rendez-vous qui fait une habitude du jour se coche depuis le fil : celle reliée sur sa fiche d'abord, sinon
  // celle que son titre suggère (« Méditation » → « Méditation 15 min »), à relier d'un geste (plan unique 03).
  const linkedHabit =
    agendaOn && journalOn
      ? await linkedHabits(
          pool,
          todayEvents.map((o) => o.eventId),
        )
      : new Map<string, string>();
  const eventHabit = (eventId: string, title: string) => {
    const linked = habits.find((h) => h.habit.id === linkedHabit.get(eventId));
    if (linked) return { id: linked.habit.id, name: linked.habit.name, done: linked.state === "done", day: today };
    const match = habitForEvent(
      title,
      habits.map((h) => ({ name: h.habit.name, h })),
    );
    return match
      ? { id: match.h.habit.id, name: match.h.habit.name, done: match.h.state === "done", day: today, suggested: true }
      : undefined;
  };
  // Vacances se gère dans Voyages : ici, un rendez-vous de vacances se lit et mène au séjour qui le couvre (plan unique 03).
  const vacationContexts = new Set(contexts.filter((c) => c.id === "vacances" || c.parent_id === "vacances").map((c) => c.id));
  const vacationHref = (contextId: string | null, day: string) => {
    if (!contextId || !vacationContexts.has(contextId)) return undefined;
    const trip = trips.find((t) => t.startsOn && t.endsOn && t.startsOn <= day && day <= t.endsOn);
    return trip ? `/voyages/${trip.id}` : "/voyages";
  };
  // Le fil de la journée (plan unique 10) : passé et réalisé distincts, une action directe par ligne.
  const sportPlan = rotation?.plan ?? null;
  const feed: FeedEntry[] = sortFeed<FeedEntry>([
    ...(agendaOn ? todayEvents : []).map((o): FeedEntry => {
      const visio = meetingUrl(o.location);
      return {
        key: `e-${o.eventId}-${o.start.toISOString()}`,
        start: o.allDay ? null : o.start.toISOString(),
        end: o.allDay ? null : o.end.toISOString(),
        time: o.allDay ? "Journée" : localTime(o.start),
        title: o.title,
        meta: [o.allDay ? "" : `jusqu'à ${localTime(o.end)}`, visio ? "visio" : (o.location ?? ""), o.contextLabel ?? ""]
          .filter(Boolean)
          .join(" · "),
        hat: o.contextId ?? "",
        color: o.contextColor,
        kind: "event",
        done: false,
        cancelled: o.status === "cancelled",
        tag: visio ? "Visio" : undefined,
        action: visio ? { kind: "link", label: "Rejoindre", href: visio, external: true } : undefined,
        href: eventHref(o),
        hrefLabel: "Ouvrir le rendez-vous",
        fiche: `evenement:${o.eventId}${o.recurring ? `@${o.start.toISOString()}` : ""}`,
        habit: eventHabit(o.eventId, o.title),
        eventId: o.eventId,
        vacationHref: vacationHref(o.contextId, today),
        details: [
          { label: "Quand", value: o.allDay ? "Toute la journée" : `${localTime(o.start)} – ${localTime(o.end)}` },
          ...(o.location ? [{ label: "Lieu", value: o.location }] : []),
          ...(o.contextLabel ? [{ label: "Casquette", value: o.contextLabel }] : []),
          { label: "Calendrier", value: o.calendarName },
          ...(o.recurring ? [{ label: "Répétition", value: "Rendez-vous récurrent" }] : []),
          ...(o.status === "cancelled" ? [{ label: "État", value: "Annulé" }] : []),
        ],
      };
    }),
    // Les tâches à heure fixe de la journée, faites comprises (barrées) : passé n'est pas réalisé.
    ...[...timedToday, ...doneTasks.filter((t) => t.status === "done" && t.dueTime && t.dueOn === today)].map((t): FeedEntry => {
      const done = t.status === "done";
      const start = taskStart(t);
      return {
        key: `t-${t.id}`,
        start: start.toISOString(),
        end: taskEnd(t).toISOString(),
        time: t.dueTime!,
        title: t.title,
        meta: [t.estimateMinutes ? `${t.estimateMinutes} min` : "", t.contextLabel ?? "", done ? "faite" : ""].filter(Boolean).join(" · "),
        hat: t.contextId ?? "",
        color: t.contextColor,
        kind: "task",
        done,
        cancelled: false,
        // À venir : on la commence ; commencée ou en retard : on la coche.
        action:
          start > now
            ? { kind: "link", label: "Commencer", href: `/concentration?tache=${t.id}` }
            : { kind: "task-done", taskId: t.id, label: "Fait" },
        href: `/taches/${t.id}`,
        hrefLabel: "Ouvrir la tâche",
        fiche: `tache:${t.id}`,
        taskId: done ? undefined : t.id,
        details: [
          { label: "Heure", value: t.dueTime! },
          ...(t.estimateMinutes ? [{ label: "Durée prévue", value: `${t.estimateMinutes} min` }] : []),
          ...(t.contextLabel ? [{ label: "Casquette", value: t.contextLabel }] : []),
          ...(t.projectTitle ? [{ label: "Projet", value: t.projectTitle }] : []),
          ...(t.notes ? [{ label: "Notes", value: t.notes }] : []),
        ],
      };
    }),
    ...slots.map((s): FeedEntry => ({
      key: `s-${s.time}`,
      start: s.at.toISOString(),
      end: new Date(s.at.getTime() + 30 * 60_000).toISOString(),
      time: formatSlot(s.time),
      title: `Prises de ${formatSlot(s.time)}`,
      // Jamais un nom de traitement ici : une heure et un nombre.
      meta: s.pending === 0 ? "tout est noté" : `${s.pending} à prendre sur ${s.entries.length}`,
      hat: "sante",
      color: null,
      kind: "slot",
      done: s.pending === 0,
      cancelled: false,
      tag: "Prise",
      action: s.pending > 0 ? { kind: "slot-taken", date: today, time: s.time, label: "C'est pris" } : undefined,
      href: "/sante/prises",
      hrefLabel: "Détail des prises",
      fiche: `prises:${today}T${s.time}`,
      details: [{ label: "À prendre", value: `${s.pending} sur ${s.entries.length}` }],
    })),
    // Colis attendus aujourd'hui : la journée, sans heure inventée.
    ...parcels
      .filter((p) => p.expectedOn === today && (p.status === "ordered" || p.status === "shipped"))
      .map((p): FeedEntry => ({
        key: `c-${p.itemId}`,
        start: null,
        end: null,
        time: "Journée",
        title: p.title,
        meta: [p.merchant, p.carrier ?? ""].filter(Boolean).join(" · "),
        hat: "",
        color: null,
        kind: "parcel",
        done: false,
        cancelled: false,
        tag: "Colis",
        action: p.trackingUrl
          ? { kind: "link", label: "Suivre", href: p.trackingUrl, external: true }
          : { kind: "link", label: "Suivre", href: "/mails?vue=commandes#colis" },
        href: "/mails?vue=commandes#colis",
        hrefLabel: "Voir les commandes",
        fiche: `colis:${p.itemId}`,
        details: [{ label: "Commande", value: [p.merchant, p.orderNumber ?? ""].filter(Boolean).join(" · ") }],
      })),
    // La séance du jour, prévue ou faite (barrée).
    ...(sportOn && sportPlan && (sportPlan.kind === "planned" || (sportPlan.kind === "done" && sportPlan.routine))
      ? [
          {
            key: "sport-jour",
            start: null,
            end: null,
            time: "Journée",
            title: `Séance : ${sportPlan.routine!.name}`,
            meta:
              sportPlan.kind === "done"
                ? "faite"
                : readiness && readinessSuggestsLight(readiness.level)
                  ? "version allégée proposée"
                  : "prévue aujourd'hui",
            hat: "sport",
            color: null,
            kind: "sport",
            done: sportPlan.kind === "done",
            cancelled: false,
            tag: "Séance",
            action: sportPlan.kind === "planned" ? { kind: "link", label: "Commencer", href: "/sport/seances" } : undefined,
            href: "/sport/seances",
            hrefLabel: "Ouvrir les séances",
            fiche: `seance:${today}`,
            details: [{ label: "Séance", value: sportPlan.routine!.name }],
          } satisfies FeedEntry,
        ]
      : []),
    // Mails dont l'échéance est aujourd'hui, sauf ceux qu'une tâche reprend déjà.
    ...dueMails.map((m): FeedEntry => ({
      key: `m-${m.itemId}`,
      start: null,
      end: null,
      time: "Journée",
      title: m.subject || "(sans objet)",
      meta: [m.from?.name || m.from?.address || "", m.summary ?? ""].filter(Boolean).join(" · "),
      hat: m.contextId ?? "",
      color: null,
      kind: "mail",
      done: false,
      cancelled: false,
      tag: "Échéance",
      action: { kind: "link", label: m.triage.needsReply ? "Répondre" : "Ouvrir", href: `/mails/${m.itemId}` },
      href: `/mails/${m.itemId}`,
      hrefLabel: "Ouvrir le mail",
      // Une facture ouvre sa fenêtre d'échéance (plan unique 21) ; un autre mail à date garde celle du mail.
      fiche: m.triage.type === "facture" ? `echeance:${m.itemId}` : `mail:${m.itemId}`,
      details: [{ label: "Échéance", value: "aujourd'hui" }],
    })),
  ]);

  const upcoming: UpcomingItem[] = [
    ...(agendaOn ? todayEvents : [])
      .filter((o) => !o.allDay && o.status !== "cancelled")
      .map((o) => ({
        id: o.eventId,
        title: o.title,
        start: o.start.toISOString(),
        end: o.end.toISOString(),
        kind: "event" as const,
        href: eventHref(o),
        location: o.location,
      })),
    ...timedToday.map((t) => ({
      id: t.id,
      title: t.title,
      start: taskStart(t).toISOString(),
      end: taskEnd(t).toISOString(),
      kind: "task" as const,
      href: `/taches/${t.id}`,
    })),
  ];
  const current = nextUp(upcoming, now);
  const focusTask = current?.item.kind === "task" ? current.item.id : undone[0]?.id;

  // ── Semaine et projets ─────────────────────────────────────────────────
  // Plan unique 15 : une paire gardée (« Garder les deux cette fois ») ne compte plus comme conflit.
  const weekSlotKey = (o: (typeof weekEvents)[number]) => slotKey({ kind: "event", id: o.eventId, start: o.start, end: o.end });
  const acceptedPairs = agendaOn ? await acceptedOverlaps(pool, weekEvents.map(weekSlotKey)) : new Set<string>();
  // Plan unique 16 : ce que la proposition « Déplacer » peut bouger, et les propositions déjà ignorées.
  const weekIds = agendaOn ? [...new Set(weekEvents.map((o) => o.eventId))] : [];
  const [dismissedSuggestions, weekFlexible, weekSyncTrouble, weekPlanned] = await Promise.all([
    agendaOn ? dismissedOverlapSuggestions(pool, weekEvents.map(weekSlotKey)) : Promise.resolve(new Set<string>()),
    flexibleEvents(pool, weekIds),
    eventsWithSyncTrouble(pool, weekIds),
    tasksPlannedIn(pool, weekIds),
  ]);
  const moveLock = (o: (typeof weekEvents)[number]): MoveLock | null =>
    !o.writable
      ? "readonly"
      : o.recurring
        ? "recurring"
        : weekSyncTrouble.has(o.eventId)
          ? "sync"
          : weekPlanned.has(o.eventId)
            ? "task"
            : null;
  const week = weekOverview(
    monday,
    (agendaOn ? weekEvents : []).map((o) => ({
      slotKey: weekSlotKey(o),
      eventId: o.eventId,
      lock: moveLock(o),
      flexible: weekFlexible.has(o.eventId),
      id: `${o.eventId}-${o.start.toISOString()}`,
      title: o.title,
      start: o.start,
      end: o.end,
      allDay: o.allDay,
      cancelled: o.status === "cancelled",
      contextId: o.contextId,
      contextColor: o.contextColor,
      vacationHref: vacationHref(o.contextId, localDate(o.start)),
    })),
    openTasks
      .filter((t) => t.dueOn && t.dueOn >= monday && t.dueOn <= sunday)
      .map((t) => ({ id: t.id, title: t.title, dueOn: t.dueOn!, contextId: t.contextId, contextColor: t.contextColor })),
    acceptedPairs,
  );
  // Plan unique 28 : un projet en attente ou archivé quitte Aujourd'hui (il reste dans Projets) ; les favoris d'abord.
  const [pilotage, metricHistory] = await Promise.all([loadPilotage(pool, contexts, now), loadMetricHistory(pool, hubApps, today)]);
  const projects = buildProjectCards(contexts, hubApps, openTasks, weekEvents, today, now, {
    pilotage,
    history: metricHistory,
    modules: new Set(modules.filter((m) => m.enabled).map((m) => m.id)),
  })
    .filter((p) => p.status === "active")
    .sort((a, b) => Number(b.favorite) - Number(a.favorite));

  // ── À savoir ───────────────────────────────────────────────────────────
  const lateLoans = openLoans.filter((l) => l.dueOn && l.dueOn < today);
  const endingWarranties = objects.filter((o) => warrantyState(o.warrantyUntil, today) === "ending");
  const month = Number(today.slice(5, 7));
  const garden = gardenWork(plants, month);
  const gardenCount = garden.sow.length + garden.plant.length + garden.harvest.length;
  const newListings = listings.filter((l) => l.status === "new").length;
  const nextTrip = trips.find((t) => t.status === "ongoing") ?? trips.find((t) => t.status === "upcoming") ?? null;
  const plural = (n: number, word: string) => `${n} ${word}${n > 1 ? "s" : ""}`;
  const facts: Fact[] = [];
  for (const p of birthdays.slice(0, 3)) {
    const b = p.nextBirthday!;
    facts.push({
      kind: "Anniversaire",
      text: `${p.displayName}${b.age ? `, ${b.age} ans` : ""} · ${b.inDays === 0 ? "aujourd'hui" : formatDay(b.date)}`,
      href: `/contacts/${p.id}`,
      action: "Ouvrir",
      fiche: `anniversaire:${p.id}`,
      tone: b.inDays === 0 ? "warning" : undefined,
    });
  }
  for (const p of parcels.slice(0, 3)) {
    const when =
      p.status === "delivered" && p.returnUntil
        ? `retour avant le ${formatDay(p.returnUntil)}`
        : p.expectedOn
          ? `attendu ${formatDay(p.expectedOn)}`
          : "en route";
    // La ligne ouvre la fenêtre du colis (plan unique 21) : « Suivre le colis » et « Marquer reçu » y sont.
    facts.push({
      kind: "Colis",
      text: `${p.title} · ${when}`,
      href: `/elements/${p.itemId}`,
      action: "Ouvrir",
      fiche: `colis:${p.itemId}`,
    });
  }
  // Un document à la fois (les deux plus proches), puis le reste en une ligne.
  for (const d of renewDocs.slice(0, 2)) {
    const expired = d.expiresOn < today;
    facts.push({
      kind: "Papiers",
      text: `${d.title} · ${expired ? `expiré depuis le ${formatDay(d.expiresOn)}` : `expire ${countdown(today, d.expiresOn)}`}`,
      href: `/documents/${d.id}`,
      action: "Voir",
      tone: expired ? "critical" : "warning",
    });
  }
  if (renewDocs.length > 2) {
    facts.push({
      kind: "Papiers",
      text: `${plural(renewDocs.length - 2, "autre document")} à renouveler`,
      href: "/documents?expire=1",
      action: "Voir",
    });
  } else if (!renewDocs.length && expiring && expiring.expired + expiring.soon > 0) {
    facts.push({
      kind: "Papiers",
      text: `Documents à renouveler · ${expiring.expired ? `${plural(expiring.expired, "expiré")}` : `${expiring.soon} bientôt`}`,
      href: "/documents?expire=1",
      action: "Voir",
      tone: expiring.expired ? "critical" : "warning",
    });
  }
  for (const l of lateLoans.slice(0, 3)) {
    const daysLate = daysBetween(l.dueOn!, today);
    const href = `/inventaire/${l.itemKind === "book" ? "livres" : "objets"}/${l.itemId}`;
    facts.push(
      l.direction === "out"
        ? {
            kind: "Prêts",
            text: `${l.itemTitle} prêté à ${l.personName} · retour dépassé de ${ageLabel(daysLate)}`,
            href,
            action: "Relancer",
            tone: "critical",
            prepare: { title: `Relancer ${l.personName}`, text: loanReminderText({ item: l.itemTitle, person: l.personName, daysLate }) },
          }
        : { kind: "Prêts", text: `${l.itemTitle} emprunté à ${l.personName} · à rendre`, href, action: "Voir", tone: "critical" },
    );
  }
  if (lateLoans.length > 3)
    facts.push({
      kind: "Prêts",
      text: `${plural(lateLoans.length - 3, "autre prêt")} en retard`,
      href: "/inventaire/prets",
      action: "Voir",
    });
  // Seuils : un budget dépassé ce mois, un plafond de défraiement à 80 % puis 95 %.
  for (const b of overspentBudgets.filter((x) => x.lines.length > 0)) {
    facts.push({
      kind: "Seuil",
      text: `Budget ${b.name} : ${plural(b.lines.length, "catégorie")} au-delà du prévu en ${MONTHS[Number(today.slice(5, 7)) - 1]}`,
      href: "/finances#depassements",
      action: "Voir",
      tone: "warning",
    });
  }
  for (const cap of allowanceCaps.filter((c) => c.year === thisYear)) {
    const progress = allowanceProgress(
      cap,
      allowanceEntries.filter((a) => a.kind === cap.kind).map((a) => ({ day: a.day, amountEur: a.amountEur })),
      today,
    );
    if (progress.level === "ok") continue;
    facts.push({
      kind: "Seuil",
      text: `${ALLOWANCE_LABELS[cap.kind]} : ${Math.round(progress.ratio * 100)} % du plafond ${thisYear}`,
      href: "/projets/tigerstorm#defraiements",
      action: "Voir",
      tone: progress.level,
    });
  }
  if (endingWarranties.length)
    facts.push({
      kind: "Garanties",
      text: `${plural(endingWarranties.length, "garantie")} qui finissent`,
      href: "/inventaire#garanties",
      action: "Voir",
    });
  if (shopping > 0) facts.push({ kind: "Courses", text: `${plural(shopping, "article")} sur la liste`, href: "/courses", action: "Liste" });
  if (nextTrip) {
    facts.push({
      kind: "Voyage",
      text:
        nextTrip.status === "ongoing"
          ? `En voyage : ${nextTrip.title}`
          : `${nextTrip.title}${nextTrip.startsOn ? ` · départ ${countdown(today, nextTrip.startsOn)}` : ""}`,
      href: `/voyages/${nextTrip.id}`,
      action: "Voir",
    });
  }
  if (gardenCount > 0) {
    const work = (Object.keys(GARDEN_ACTIONS) as (keyof typeof GARDEN_ACTIONS)[])
      .filter((a) => garden[a].length > 0)
      .map((a) => `${GARDEN_ACTIONS[a].verb} : ${garden[a].length}`)
      .join(" · ");
    facts.push({ kind: "Potager", text: `${work} en ${MONTHS[month - 1]}`, href: "/homestead/potager", action: "Voir" });
  }
  if (newListings > 0)
    facts.push({ kind: "Terrains", text: `${plural(newListings, "terrain")} à regarder`, href: "/homestead/terrains", action: "Voir" });
  if (hub && hub.newRequests > 0)
    facts.push({
      kind: "Projets",
      text: hub.newRequests > 1 ? `${hub.newRequests} nouvelles demandes` : "1 nouvelle demande",
      href: "/hub",
      action: "Ouvrir",
    });

  // ── SYLAS a remarqué ───────────────────────────────────────────────────
  const plan = rotation?.plan ?? null;
  const lightSession = Boolean(readiness && readinessSuggestsLight(readiness.level));
  const toClassify = budgets.reduce((n, b) => n + b.toClassify, 0);
  // Plan unique 22 : le lot de catégories proposées par Claude, et les écritures vers Actual en échec, se valident dans une fenêtre.
  const classProposals = budgets.reduce((n, b) => n + b.proposals, 0);
  const failedWrites = budgets.reduce((n, b) => n + b.failedWrites, 0);
  // « On t'attend » : les mails à traiter qui demandent une réponse (le tri l'a dit), les plus urgents d'abord.
  const replyMails = mails.filter((m) => m.triage.needsReply !== false).slice(0, 3);
  // Lot 20 : ce qui attend une réponse dans Slack (messages privés, mentions), relevé par le connecteur.
  // Slack appartient au module Messages depuis l'intégration du 19/12/2026 : coupé, il ne s'affiche plus ici.
  const slackWaiting = messagesOn ? await listSlackWaiting(pool, { limit: 4 }) : [];
  // Étape 10A : les suivis de mails (la relance est un vrai brouillon) et les réponses vues sur une messagerie.
  const [followups, elsewhere] = mailsOn
    ? await Promise.all([listFollowups(pool, { today }), messagesOn ? possibleReplies(pool, getKeyring()) : Promise.resolve([])])
    : [[], []];
  const followupOfTask = new Map(followups.map((f) => [f.taskId, f]));
  const pendingVisit = rotation?.pending[0] ?? null;
  // Une remarque écartée ne revient pas de la journée (plan unique 11).
  const showLight = lightSession && plan?.kind === "planned" && !dismissed.has("seance-allegee");
  const showClassify = toClassify > 0 && !dismissed.has("a-classer");
  const remarks = Boolean(pendingVisit) || showLight || showClassify;

  // ── Santé générale (plan unique 12) ────────────────────────────────────
  // Les mesures chiffrées ne sont lues, déchiffrées et envoyées qu'après le contrôle SERVEUR de la
  // reconfirmation (moins de 30 minutes) ; sinon seul le nombre de mesures suivies part au navigateur.
  let health: HealthView | null = null;
  if (healthOn) {
    if (isRecentAuth(session.sessionCreatedAt)) {
      try {
        const keyring = getKeyring();
        const from = healthFrom(today);
        const [vo2max, sleep, restingHr, hrv, steps, weight] = await Promise.all([
          readMetric(pool, keyring, "vo2max", from, today),
          readSleepHours(pool, keyring, from, today),
          readMetric(pool, keyring, "resting_hr", from, today),
          readMetric(pool, keyring, "hrv", from, today),
          readMetric(pool, keyring, "steps", from, today),
          readMetric(pool, keyring, "weight", from, today),
        ]);
        await audit(pool, { actor: "owner", action: "health.record_viewed", target: "sante", details: { page: "aujourdhui" } });
        const series = { vo2max, sleep, resting_hr: restingHr, hrv, steps, weight };
        health = {
          state: "open",
          closesAt: new Date(session.sessionCreatedAt.getTime() + RECENT_AUTH_SECONDS * 1000).toISOString(),
          tiles: {
            semaine: healthTiles(series, today, "semaine"),
            mois: healthTiles(series, today, "mois"),
            annee: healthTiles(series, today, "annee"),
          },
        };
      } catch {
        // Sans détail : une erreur de déchiffrement ne doit rien laisser filer vers le navigateur.
        health = { state: "error" };
      }
    } else {
      const tracked = (await metricCoverage(pool)).filter((c) => HEALTH_TILES.some((t) => t.kind === c.kind)).length;
      health = { state: "locked", tracked };
    }
  }

  // ── Sport ──────────────────────────────────────────────────────────────

  // ── Habitudes et Hall of Fame ──────────────────────────────────────────
  const todayHabits = habits.filter((h) => h.scheduled);
  const habitsDone = todayHabits.filter((h) => h.state === "done").length;
  const hallCards = hallBand(
    timeline.flatMap((y) => y.entries),
    today,
  );

  const summary = [
    current && !current.ongoing ? `Prochain rendez-vous : ${current.item.title} à ${formatTime(new Date(current.item.start))}.` : "",
    tasksOn && taskCounts.aujourdhui > 0 ? `${plural(taskCounts.aujourdhui, "tâche")} pour aujourd'hui.` : "",
    mailCounts && mailCounts["a-traiter"] > 0 ? `${plural(mailCounts["a-traiter"], "mail")} à traiter.` : "",
    proposals.length > 0 ? `${plural(proposals.length, "proposition")} à valider.` : "",
  ].filter(Boolean);
  // Chaque bloc du moment salue à sa façon : le briefing du matin dit bonjour même lu à 19 h.
  const greet = (m: Moment) => `${momentGreeting(m)} ${firstName}.`;
  // Plan unique 08 : le trajet des prochains rendez-vous qui ont un lieu (train et météo, quand on les connaît).
  const travel = Object.fromEntries(
    upcoming
      .filter((u) => u.kind === "event" && u.location && Date.parse(u.start) > now.getTime())
      .slice(0, 3)
      .map((u) => [
        u.id,
        <Suspense key={u.id} fallback={null}>
          <NextTrip eventId={u.id} start={u.start} appointments={appointmentTrainsLive} weather={weather} />
        </Suspense>,
      ]),
  );
  // Les trois points saillants du briefing ; ses chiffres du jour sont déjà dans la phrase d'accueil.
  const highlights = briefing ? briefingHighlights(briefing.content) : [];

  return (
    <TodayFrame
      initialMoment={moment}
      banner={<NextUp items={upcoming} renderedAt={now.toISOString()} travel={travel} focusOngoing={focusOngoing} />}
      // Le titre visible a cédé sa place (plan unique 08) : la date est dans le briefing, le titre reste pour les lecteurs d'écran.
      heading={<h1 className="sr">Aujourd&apos;hui, {formatDayLong(today)}</h1>}
      initialHat={hat}
      // Le Homestead n'est pas une casquette du quotidien : pas de filtre pour lui ici.
      hats={contexts.filter((c) => c.id !== "homestead" && !c.parent_id).map((c) => ({ id: c.id, label: c.label, color: c.color }))}
      parents={Object.fromEntries(contexts.filter((c) => c.parent_id).map((c) => [c.id, c.parent_id!]))}
    >
      {/* Le bloc du moment : un seul est montré à la fois (feuille de style, d'après data-moment). */}
      <div className="today-hero" data-for="matin">
        <Panel
          id="briefing"
          title={
            assistantOn ? `Briefing du ${formatDayLong(today)}${briefing ? ` · écrit à ${spokenTime(briefing.createdAt)}` : ""}` : "Bonjour"
          }
          span={8}
          aside={
            assistantOn ? (
              // Les briefings et revues des jours passés restent à un clic.
              <Link href="/assistant/textes">Archives</Link>
            ) : undefined
          }
        >
          <div className="briefing">
            <Orb />
            <div className="stack" style={{ gap: 10 }}>
              <p className="hero-line">
                {greet("matin")} {summary.join(" ") || "Rien ne presse pour l'instant."}
              </p>
              {highlights.length > 0 && (
                <ul className="briefing-points" aria-label="Points saillants">
                  {highlights.map((point) => (
                    <li key={point}>{point}</li>
                  ))}
                </ul>
              )}
              {assistantOn &&
                (briefing ? (
                  highlights.length > 0 ? (
                    <details className="briefing-full">
                      <summary>Lire tout le briefing</summary>
                      <div className="prose">{briefing.content}</div>
                    </details>
                  ) : (
                    <div className="prose">{briefing.content}</div>
                  )
                ) : (
                  <Empty>
                    Le briefing du jour s&apos;écrit à 6 h 30
                    {aiSettings.keySource ? "" : " (il faut d'abord une clé Claude : Réglages › IA)"}.{" "}
                    <Link href="/automatisations#briefing-du-matin">Le lancer maintenant</Link>.
                  </Empty>
                ))}
              {assistantOn && (
                <p className="cluster">
                  <Link className="btn primary" href="/assistant">
                    Parler à SYLAS
                  </Link>
                  {briefing && (
                    <ListenButton text={briefing.content} label={`Écouter · ${listenMinutes(briefing.content)} min`} className="btn" />
                  )}
                </p>
              )}
            </div>
          </div>
        </Panel>
        {(weather || notesOn) && (
          <Panel id="meteo" title="Météo et citation" span={4}>
            {weather && (
              <p className="weather">
                <span className="tiny soft">{aiSettings.weather.label}</span>
                {weatherSentence(weather)}
              </p>
            )}
            {quote ? (
              <figure className="quote">
                <blockquote>{quote.text}</blockquote>
                <figcaption className="tiny soft">{quote.author ? `— ${quote.author} · ` : ""}citation du jour</figcaption>
              </figure>
            ) : (
              notesOn && (
                <Empty>
                  Pas encore de citation. <Link href="/notes/citations">En ajouter</Link>.
                </Empty>
              )
            )}
          </Panel>
        )}
      </div>

      <div className="today-hero" data-for="journee">
        <Panel id="maintenant" title={current?.ongoing ? "En ce moment" : "Ensuite"} span={12}>
          {current ? (
            <div className="row" style={{ flexWrap: "wrap", gap: 16 }}>
              <div className="stack" style={{ gap: 4 }}>
                <p className="hero-line">
                  <Link href={current.item.href}>{current.item.title}</Link>
                </p>
                <p className="soft">
                  {formatTime(new Date(current.item.start))} – {formatTime(new Date(current.item.end))}
                  {undone.length > 0 && ` · ${plural(undone.length, "tâche")} encore aujourd'hui`}
                </p>
              </div>
              {focusTask && (
                <Link className="btn primary" href={`/concentration?tache=${focusTask}`}>
                  En concentration
                </Link>
              )}
            </div>
          ) : (
            <Empty>
              Plus rien d&apos;agendé aujourd&apos;hui.
              {focusTask && (
                <>
                  {" "}
                  Un moment pour avancer une tâche ? <Link href={`/concentration?tache=${focusTask}`}>Mode concentration</Link>.
                </>
              )}
            </Empty>
          )}
        </Panel>
      </div>

      <div className="today-hero" data-for="soir">
        <Panel id="bilan" title="Bilan du jour" span={7}>
          <div className="stack" style={{ gap: 10 }}>
            <p className="hero-line">
              {greet("soir")}{" "}
              {doneToday.length > 0
                ? `${plural(doneToday.length, "chose")} faite${doneToday.length > 1 ? "s" : ""} aujourd'hui.`
                : "Rien de coché aujourd'hui."}
            </p>
            <p className="cluster">
              <span className="pill" data-tone="ok">
                {doneToday.length} faite{doneToday.length > 1 ? "s" : ""}
              </span>
              <span className="pill" data-tone={undone.length ? "critical" : undefined}>
                {undone.length} pas faite{undone.length > 1 ? "s" : ""}
              </span>
            </p>
            {undone.length > 0 && (
              <ul className="list" style={{ gap: 6 }}>
                {undone.slice(0, 4).map((t) => (
                  <li key={t.id} data-hat={t.contextId ?? ""}>
                    <Link href={`/taches/${t.id}`}>{t.title}</Link>
                  </li>
                ))}
              </ul>
            )}
            {journalOn && (
              <p>
                <Link className="btn primary" href="/journal">
                  {written ? "Relire le journal du soir" : "Écrire le journal du soir"}
                </Link>
              </p>
            )}
          </div>
        </Panel>
        <Panel id="demain" title="Demain en un coup d'œil" span={5}>
          {tomorrowEvents.length === 0 && !openTasks.some((t) => t.dueOn === tomorrow) ? (
            <Empty>Rien d&apos;agendé demain.</Empty>
          ) : (
            <ul className="list" style={{ gap: 6 }}>
              {tomorrowEvents.map((o) => (
                <li key={`${o.eventId}-${o.start.toISOString()}`} className="row" data-hat={o.contextId ?? ""}>
                  <Link href={eventHref(o)}>{o.title}</Link>
                  <span className="mono tiny">{o.allDay ? "Journée" : localTime(o.start)}</span>
                </li>
              ))}
              {openTasks
                .filter((t) => t.dueOn === tomorrow)
                .map((t) => (
                  <li key={t.id} className="row" data-hat={t.contextId ?? ""}>
                    <Link href={`/taches/${t.id}`}>{t.title}</Link>
                    <span className="mono tiny">{t.dueTime ?? "Échéance"}</span>
                  </li>
                ))}
            </ul>
          )}
        </Panel>
      </div>

      {tasksOn && (
        <section className="capture" id="capture" aria-label="Capture rapide">
          <CaptureBar today={today} contexts={contexts} categories={categories} notes={notesOn} agenda={agendaOn} />
          {taskCounts["a-trier"] > 0 && (
            <Link className="tiny" href="/taches?vue=a-trier">
              {plural(taskCounts["a-trier"], "capture")} à trier
            </Link>
          )}
        </section>
      )}

      <div className="today-grid">
        <div className="today-main">
          <Panel id="fil" title="Le fil de la journée" span={12} aside={<Link href="/agenda">Agenda</Link>}>
            <DayFeed
              entries={feed}
              renderedAt={now.toISOString()}
              empty={
                agendaOn && !connectors.some((c) => c.kind === "icloud-caldav" || c.kind === "google-caldav")
                  ? "Rien aujourd'hui (aucun agenda n'est encore connecté : Réglages › Agenda)."
                  : "Rien d'agendé aujourd'hui."
              }
            />
          </Panel>

          {((sportOn && rotation) || health) && (
            <Panel id="sport" title="Santé et sport" span={12} aside={<Link href={sportOn ? "/sport" : "/sante/mesures"}>Tout voir</Link>}>
              <div className="stack" style={{ gap: 10 }}>
                {plan?.kind === "none" && <Empty>Pas encore de rotation : crée tes séances dans Sport › Plan.</Empty>}
                {plan?.kind === "planned" && (
                  <p>
                    Séance prévue : <strong>{plan.routine.name}</strong>
                    {lightSession && <span className="tiny warn"> · version allégée proposée</span>}
                  </p>
                )}
                {plan?.kind === "next" && (
                  <p>
                    Prochaine séance : <strong>{plan.routine.name}</strong>
                  </p>
                )}
                {plan?.kind === "rest" && (
                  <p>
                    Repos. Prochaine séance : <strong>{plan.routine.name}</strong>, {formatDay(plan.nextDay)}.
                  </p>
                )}
                {plan?.kind === "done" && <p>Séance du jour faite{plan.routine ? ` : ${plan.routine.name}` : ""}. ✓</p>}
                <SportViews
                  series={
                    sportOn && rotation
                      ? {
                          semaine: sportSeries(workoutDays, today, "semaine"),
                          mois: sportSeries(workoutDays, today, "mois"),
                          annee: sportSeries(workoutDays, today, "annee"),
                        }
                      : null
                  }
                  forme={
                    readiness
                      ? {
                          label: READINESS_LABELS[readiness.level],
                          detail: readiness.reasons.map((r) => READINESS_REASON_LABELS[r]).join(", "),
                        }
                      : null
                  }
                  healthOn={healthOn}
                  health={health}
                />
              </div>
            </Panel>
          )}

          <div className="today-boxes">
            {(assistantOn || classProposals + failedWrites > 0) && (
              <Panel
                id="propositions"
                title="À valider"
                span={12}
                aside={
                  <span className="cluster" style={{ gap: 8 }}>
                    <b>{proposalCount}</b>
                    <Link href="/assistant#propositions">Tout voir</Link>
                  </span>
                }
              >
                {classProposals + failedWrites > 0 && (
                  <p className="validate-batch">
                    <FicheButton fiche="valider:classement" className="btn small">
                      {classProposals > 0
                        ? `Classer ${plural(classProposals, "transaction")} proposée${classProposals > 1 ? "s" : ""} par Claude`
                        : `${plural(failedWrites, "catégorie")} à réécrire dans Actual`}
                    </FicheButton>
                  </p>
                )}
                {!assistantOn ? null : proposals.length === 0 ? (
                  <Empty>Aucune proposition de SYLAS en attente.</Empty>
                ) : (
                  <div className="stack" style={{ gap: 8 }}>
                    {proposals.map((p) => (
                      <ProposalCard
                        key={p.id}
                        proposal={{ id: p.id, summary: p.summary, source: p.source, status: p.status, error: p.error }}
                      />
                    ))}
                  </div>
                )}
              </Panel>
            )}
            {mailsOn && (
              <Panel id="mails" title="Mails à traiter" span={12} aside={mailCounts ? <b>{mailCounts["a-traiter"]}</b> : undefined}>
                <MailList mails={mails} today={today} empty="Aucun mail n'attend ta réponse ni une action." compact preview />
                <Link className="lnk" href="/mails">
                  Boîte unifiée →
                </Link>
              </Panel>
            )}
          </div>

          <Panel
            id="notifications"
            title="Notifications"
            span={12}
            aside={notifications.length ? <b>{plural(notifications.length, "non lue")}</b> : "À jour"}
          >
            {notifications.length === 0 ? (
              <Empty>Rien de nouveau. Les alertes importantes arrivent aussi sur ton iPhone.</Empty>
            ) : (
              <div className="stack">
                <ul className="list" style={{ gap: 8 }}>
                  {notifications.map((n) => (
                    <li key={n.id} className="row">
                      <span>
                        <span
                          className="dot"
                          data-status={n.level === "critical" ? "critical" : n.level === "warning" ? "warning" : "ok"}
                          aria-hidden="true"
                        />
                        {n.href ? <Link href={n.href}>{n.title}</Link> : n.title}
                      </span>
                      <span className="mono muted tiny">{formatAgo(n.created_at)}</span>
                    </li>
                  ))}
                </ul>
                <MarkAllRead />
              </div>
            )}
          </Panel>
        </div>

        <div className="today-side">
          <Panel id="a-savoir" title="Aujourd'hui, à savoir" span={12}>
            {facts.length === 0 ? (
              <Empty>Rien de particulier aujourd&apos;hui.</Empty>
            ) : (
              <ul className="facts-list">
                {facts.map((f, i) => (
                  <li key={`${f.kind}-${i}`}>
                    <span className="fact-kind" data-tone={f.tone} data-kind={f.kind}>
                      {f.kind}
                    </span>
                    <span className="fact-text">{f.text}</span>
                    {/* Le nom accessible reprend la ligne : cinq « Voir » d'affilée ne disent rien à l'oreille. */}
                    {f.fiche ? (
                      <FicheButton fiche={f.fiche} className="fact-open tiny" label={`${f.action} : ${f.text}`}>
                        {f.action}
                      </FicheButton>
                    ) : f.prepare ? (
                      <PrepareMessage
                        action={f.action}
                        label={f.text}
                        title={f.prepare.title}
                        text={f.prepare.text}
                        sourceHref={f.href}
                        sourceLabel="Ouvrir la fiche"
                      />
                    ) : f.external ? (
                      <a href={f.href} className="tiny" target="_blank" rel="noopener noreferrer" aria-label={`${f.action} : ${f.text}`}>
                        {f.action}
                      </a>
                    ) : (
                      <Link href={f.href} className="tiny" aria-label={`${f.action} : ${f.text}`}>
                        {f.action}
                      </Link>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </Panel>

          {contactQuestions && contactQuestions.items.length > 0 && (
            <Panel
              id="contacts-a-completer"
              title="Questions sur tes contacts"
              span={12}
              aside={<Link href="/contacts/a-completer">Toute la file</Link>}
            >
              <CompletionQueue
                items={contactQuestions.items}
                label="Questions du jour sur tes contacts"
                empty="Rien à demander aujourd'hui."
              />
            </Panel>
          )}

          {remarks && (
            <section className="panel s12 remark" aria-labelledby="t-remarque" id="remarque">
              <h2 id="t-remarque" className="lbl">
                <span>SYLAS a remarqué</span>
              </h2>
              <div className="stack" style={{ gap: 10 }}>
                {pendingVisit && (
                  <div className="stack" style={{ gap: 6 }}>
                    <p>
                      Arrivée à {pendingVisit.place ?? "la salle"} à {formatTime(pendingVisit.arrivedAt ?? pendingVisit.startedAt)} : je la
                      compte comme séance ?
                    </p>
                    <PendingWorkoutActions
                      id={pendingVisit.id}
                      label={`arrivée de ${formatTime(pendingVisit.arrivedAt ?? pendingVisit.startedAt)}`}
                    />
                  </div>
                )}
                {showLight && plan?.kind === "planned" && (
                  <div className="stack" style={{ gap: 6 }}>
                    <p>Ta forme du jour est basse : une version allégée de {plan.routine.name} ?</p>
                    <RemarkActions
                      remark="seance-allegee"
                      label="version allégée de la séance"
                      accept={{ label: "Voir la séance", href: "/sport/seances" }}
                      dismiss="Pas aujourd'hui"
                    />
                  </div>
                )}
                {showClassify && (
                  <div className="stack" style={{ gap: 6 }}>
                    <p>{plural(toClassify, "transaction")} à classer.</p>
                    <RemarkActions
                      remark="a-classer"
                      label="transactions à classer"
                      accept={{ label: "Les classer", href: "/finances/transactions?vue=a-classer" }}
                      dismiss="Plus tard"
                    />
                  </div>
                )}
              </div>
            </section>
          )}

          {journalOn && (
            <Panel
              id="habitudes"
              title="Habitudes du jour"
              span={12}
              aside={
                <span>
                  {habitsDone} / {todayHabits.length}
                </span>
              }
            >
              {habits.length === 0 ? (
                <Empty>
                  Aucune habitude. <Link href="/journal/habitudes">Crée-les</Link>.
                </Empty>
              ) : (
                <HabitChecklist
                  day={today}
                  habits={todayHabits.map((h) => ({
                    id: h.habit.id,
                    name: h.habit.name,
                    state: h.state,
                    automatic: h.automatic,
                    scheduled: h.scheduled,
                    planned: h.planned,
                    measure: h.habit.measure && h.measured ? { kind: h.habit.measure, ...h.measured } : null,
                    detail: [describeFrequency(h.habit), h.streak.value ? `série de ${describeStreak(h.streak)}` : ""]
                      .filter(Boolean)
                      .join(" · "),
                  }))}
                />
              )}
              <p className="cluster">
                <Link className="btn small" href="/journal/historique">
                  Historique
                </Link>
                <Link className="btn small" href="/journal">
                  {written ? "Journal écrit" : "Écrire le journal"}
                </Link>
              </p>
            </Panel>
          )}

          {tasksOn && (
            <Panel
              id="taches"
              title="Tâches"
              span={12}
              aside={
                <span className="cluster" style={{ gap: 8 }}>
                  <b>{panelLate.length + panelToday.length}</b>
                  <Link href="/taches">Toutes</Link>
                </span>
              }
            >
              {panelLate.length + panelToday.length + waitingTasks.length + panelSoon.length === 0 ? (
                <Empty>
                  Rien d&apos;urgent : aucune tâche en retard, pour aujourd&apos;hui, en attente ou dans les trois jours qui viennent.
                </Empty>
              ) : (
                // Plan unique 11 : en retard, aujourd'hui, en attente d'une réponse ; « À venir » replié, à un clic.
                <div className="task-groups">
                  {panelLate.length > 0 && (
                    <section aria-labelledby="t-taches-retard">
                      <h3 id="t-taches-retard" className="group-label" data-tone="critical">
                        En retard · {panelLate.length}
                      </h3>
                      <TaskList tasks={panelLate.slice(0, 5).map(toTaskItem)} today={today} empty="" />
                      <MoreLink shown={5} total={panelLate.length} href="/taches?vue=aujourdhui" />
                    </section>
                  )}
                  {panelToday.length > 0 && (
                    <section aria-labelledby="t-taches-jour">
                      <h3 id="t-taches-jour" className="group-label" data-tone="today">
                        Aujourd&apos;hui · {panelToday.length}
                      </h3>
                      <TaskList tasks={panelToday.slice(0, 6).map(toTaskItem)} today={today} empty="" />
                      <MoreLink shown={6} total={panelToday.length} href="/taches?vue=aujourdhui" />
                    </section>
                  )}
                  {waitingTasks.length > 0 && (
                    <section aria-labelledby="t-taches-attente">
                      <h3 id="t-taches-attente" className="group-label">
                        En attente d&apos;une réponse · {taskCounts["en-attente"]}
                      </h3>
                      <TaskList tasks={waitingTasks.slice(0, 4).map(toTaskItem)} today={today} empty="" />
                      <MoreLink shown={4} total={taskCounts["en-attente"]} href="/taches?vue=en-attente" />
                    </section>
                  )}
                  {panelSoon.length > 0 && (
                    <details className="task-later">
                      <summary>
                        À venir · {panelSoon.length}
                        <span className="tiny soft"> (trois prochains jours)</span>
                      </summary>
                      <TaskList tasks={panelSoon.slice(0, 6).map(toTaskItem)} today={today} empty="" />
                      <MoreLink shown={6} total={panelSoon.length} href="/taches?vue=a-venir" />
                    </details>
                  )}
                </div>
              )}
            </Panel>
          )}
          {(tasksOn || mailsOn || slackWaiting.length > 0) && (
            <Panel
              id="attente"
              title="Qui attend quoi"
              span={12}
              aside={
                replyMails.length + slackWaiting.length + waitingTasks.length > 0 ? (
                  <b>{replyMails.length + slackWaiting.length + waitingTasks.length}</b>
                ) : undefined
              }
            >
              {waitingTasks.length + elsewhere.length + replyMails.length + slackWaiting.length === 0 ? (
                <Empty>
                  Personne n&apos;attend rien de toi, et tu n&apos;attends personne. Une tâche mise « en attente de … » se suit ici.
                </Empty>
              ) : (
                <div className="stack" style={{ gap: 6 }}>
                  {(replyMails.length > 0 || slackWaiting.length > 0) && (
                    <section aria-labelledby="t-on-attend">
                      <h3 id="t-on-attend" className="group-label" data-tone="critical">
                        On t&apos;attend
                      </h3>
                      {replyMails.length > 0 && (
                        <ul className="facts-list waiting-list" aria-label="Mails">
                          {replyMails.map((m) => {
                            const age = daysBetween(localDate(m.receivedAt), today);
                            const subject = m.subject || "(sans objet)";
                            return (
                              <li key={m.itemId}>
                                <span className="fact-kind" data-kind="Mail">
                                  Mail
                                </span>
                                <span className="fact-text">
                                  {/* Plan unique 22 : la ligne ouvre la fenêtre du mail (résumé, pièce jointe, réponse prête, tâche liée). */}
                                  <FicheButton fiche={`mail:${m.itemId}`} className="fact-title-open">
                                    {subject}
                                  </FicheButton>
                                  <span className="fact-source">{m.from?.name || m.from?.address || "expéditeur inconnu"}</span>
                                </span>
                                <span className="fact-age" data-tone={ageTone(age, 2, 3)}>
                                  {ageLabel(age)}
                                </span>
                                {/* La réponse se prépare dans le mail (brouillon), elle ne part jamais d'ici. */}
                                <Link className="btn small" href={`/mails/${m.itemId}#reponse`} aria-label={`Répondre : ${subject}`}>
                                  Répondre
                                </Link>
                              </li>
                            );
                          })}
                        </ul>
                      )}
                      {slackWaiting.length > 0 && (
                        <Link className="lnk" href="/messages">
                          Messages · Tout voir →
                        </Link>
                      )}
                      {slackWaiting.length > 0 && (
                        <ul className="facts-list waiting-list" aria-label="Slack">
                          {slackWaiting.map((w) => {
                            const age = daysBetween(localDate(w.receivedAt), today);
                            const label = w.kind === "dm" ? `${w.author} sur Slack` : `${w.author} dans ${w.place}`;
                            return (
                              <li key={w.id}>
                                <span className="fact-kind" data-kind="Slack">
                                  Slack
                                </span>
                                <span className="fact-text">
                                  {w.excerpt || "(message sans texte)"}
                                  <span className="fact-source">
                                    {label}
                                    {w.messages > 1 ? ` · ${w.messages} messages` : ""}
                                  </span>
                                </span>
                                <span className="fact-age" data-tone={ageTone(age, 2, 3)}>
                                  {ageLabel(age)}
                                </span>
                                <SlackWaitingActions id={w.id} label={label} permalink={w.permalink} taskId={w.taskId} />
                              </li>
                            );
                          })}
                        </ul>
                      )}
                      {(mailCounts?.["a-traiter"] ?? 0) > replyMails.length && (
                        <p className="tiny">
                          <Link href="/mails">{plural(mailCounts!["a-traiter"] - replyMails.length, "autre mail")} à traiter</Link>
                        </p>
                      )}
                    </section>
                  )}
                  {waitingTasks.length + elsewhere.length > 0 && (
                    <section aria-labelledby="t-tu-attends">
                      <h3 id="t-tu-attends" className="group-label">
                        Tu attends
                      </h3>
                      {elsewhere.slice(0, 2).map((p) => (
                        <PossibleReplyCard key={p.followupId} reply={toPossibleView(p)} />
                      ))}
                      {(followups.length > 0 || elsewhere.length > 2) && (
                        <Link className="lnk" href="/mails?vue=suivis">
                          Réponses attendues par mail · Tout voir →
                        </Link>
                      )}
                      <ul className="facts-list waiting-list">
                        {waitingTasks.map((t) => {
                          const followup = followupOfTask.get(t.id);
                          // Un suivi de mail compte depuis l'envoi, pas depuis la dernière retouche de sa tâche.
                          const age = daysBetween(localDate(followup?.sentAt ?? t.updatedAt), today);
                          return (
                            <li key={t.id} data-hat={t.contextId ?? ""}>
                              <span className="fact-kind" data-kind={followup ? "Mail" : "Tâche"}>
                                {followup ? "Mail" : "Tâche"}
                              </span>
                              <span className="fact-text">
                                {/* Plan unique 22 : la ligne ouvre la fenêtre de la tâche. */}
                                <FicheButton fiche={`tache:${t.id}`} className="fact-title-open">
                                  {followup?.subject || t.title}
                                </FicheButton>
                                <span className="fact-source">{t.waitingFor ?? "une réponse"}</span>
                              </span>
                              <span className="fact-age" data-tone={ageTone(age, 7, 14)}>
                                {ageLabel(age)}
                              </span>
                              {followup ? (
                                <NudgeButton id={followup.id} subject={followup.subject || t.title} ready={followup.state === "ready"}>
                                  {followup.state === "ready" ? "Relire" : "Relancer"}
                                </NudgeButton>
                              ) : (
                                <PrepareMessage
                                  action="Relancer"
                                  label={t.title}
                                  title={`Relancer${t.waitingFor ? ` ${t.waitingFor}` : ""}`}
                                  text={followUpText({ what: t.title, days: age })}
                                  sourceHref={`/taches/${t.id}`}
                                  sourceLabel="Ouvrir la tâche"
                                />
                              )}
                            </li>
                          );
                        })}
                      </ul>
                    </section>
                  )}
                </div>
              )}
            </Panel>
          )}
          {healthOn && slots.length > 0 && (
            // Repliable (plan unique 09) ; ouvert tant qu'une prise attend.
            <FoldPanel
              id="prises"
              title="Prises du jour"
              aside={<b>{slots.reduce((n, s) => n + s.pending, 0)} à prendre</b>}
              defaultOpen={slots.some((s) => s.pending > 0)}
            >
              <SlotList
                date={today}
                now={now.toISOString()}
                slots={slots.map((s) => ({ time: s.time, at: s.at.toISOString(), pending: s.pending, total: s.entries.length }))}
              />
            </FoldPanel>
          )}
          {(trainBoardsLive || appointmentTrainsLive) && (
            // Repliable (plan unique 09) : les horaires restent à un clic, sans allonger la colonne.
            <FoldPanel id="trains" title="Prochains trains" defaultOpen={false}>
              <p className="tiny">
                <Link href="/voyages#trains">Trajets habituels</Link>
              </p>
              <Suspense fallback={<p className="tiny soft">Lecture des horaires…</p>}>
                <div className="stack">
                  {appointmentTrainsLive && (
                    <AwaitAppointmentTrains
                      appointments={appointmentTrainsLive}
                      emptyText={trainBoardsLive ? undefined : "Aucun rendez-vous dans une autre gare d'ici demain soir."}
                    />
                  )}
                  {trainBoardsLive && <AwaitTrainBoards boards={trainBoardsLive} />}
                </div>
              </Suspense>
            </FoldPanel>
          )}
        </div>
      </div>

      {agendaOn && (
        <WeekPanel
          week={week}
          today={today}
          hats={contexts.filter((c) => c.color).map((c) => ({ id: c.id, label: c.label, color: c.color! }))}
          suggestion={conflictSuggestion(week, today, now, acceptedPairs, dismissedSuggestions)}
        />
      )}

      <FinancesPanel
        data={finance}
        monthName={MONTHS[month - 1]!}
        hat={hat}
        hats={contexts.filter((c) => c.id !== "homestead" && !c.parent_id).map((c) => ({ id: c.id, label: c.label }))}
        parents={Object.fromEntries(contexts.filter((c) => c.parent_id).map((c) => [c.id, c.parent_id!]))}
      />

      {projects.length > 0 && <ProjectsPanel projects={projects} />}

      {hallOn && <HallBand cards={hallCards} today={today} idea={idea} />}

      {/* Plan unique 18 : la fenêtre unique des lignes du fil, ouverte par l'adresse (`?fiche=`). */}
      <FicheHost
        kinds={["evenement", "tache", "mail", "colis", "anniversaire", "seance", "prises", "echeance", "projet", "valider"]}
        previews={Object.fromEntries(feed.map((e) => [e.fiche, feedFiche(e)]))}
      />
    </TodayFrame>
  );
}

/** « N autres » sous un groupe tronqué (plan unique 11) : rien ne disparaît sans le dire. */
function MoreLink({ shown, total, href }: { shown: number; total: number; href: string }) {
  if (total <= shown) return null;
  const more = total - shown;
  return (
    <Link className="tiny lnk" href={href}>
      {more} autre{more > 1 ? "s" : ""} →
    </Link>
  );
}
