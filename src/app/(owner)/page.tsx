import Link from "next/link";
import type { CSSProperties } from "react";
import { ContextChip, Empty, Orb, Panel, StatusDot, type Status } from "@/components/hud";
import { MarkAllRead } from "@/components/notifications/mark-all-read";
import { formatAgo, formatDay, formatTime, greeting } from "@/components/format";
import { ListenButton } from "@/components/assistant/chat";
import { ProposalCard } from "@/components/assistant/proposal-card";
import { MailList } from "@/components/mail/mail-list";
import { QuickAdd } from "@/components/tasks/quick-add";
import { TaskList } from "@/components/tasks/task-list";
import { SlotList } from "@/components/health/slots";
import { HabitChecklist } from "@/components/journal/journal-forms";
import { PendingWorkoutActions } from "@/components/sport/workout-forms";
import { toTaskItem } from "@/components/tasks/to-item";
import { addDays, localDate, localTime, startOfLocalDay, startOfWeek } from "@/lib/time";
import { listOccurrences } from "@/domains/calendar/events";
import { listCategories } from "@/domains/tasks/categories";
import { countTaskViews, topPriorities } from "@/domains/tasks/tasks";
import { healthThresholds } from "@/lib/env";
import { listContexts } from "@/lib/contexts/contexts";
import { countItemsByContext } from "@/lib/items/items";
import { listEvents } from "@/lib/events/events";
import { EVENT_LABELS, isEventType } from "@/lib/events/catalog";
import { listNotifications } from "@/lib/notifications/notifications";
import { listModules } from "@/lib/modules/settings";
import { CHECK_LABELS, checkWorker, listChecks, type CheckName } from "@/lib/system/health";
import { getAiSettings } from "@/ai/settings";
import { getBriefing } from "@/domains/assistant/briefings";
import { listProposals } from "@/domains/assistant/proposals";
import { fetchWeather, weatherSentence } from "@/domains/assistant/weather";
import { countMailViews, topMails } from "@/domains/mail/inbox";
import { listOpenParcels } from "@/domains/mail/parcels";
import { hubCounts, listHubEntries } from "@/domains/hub/hub";
import { listPeople } from "@/domains/crm/people";
import { countExpiringDocuments } from "@/domains/documents/documents";
import { daySchedule } from "@/domains/health/intakes";
import { countOpenShopping } from "@/domains/health/shopping";
import { formatCents } from "@/domains/finances/format";
import { listBudgets } from "@/domains/finances/overview";
import { describeFrequency, describeStreak } from "@/domains/journal/format";
import { isWritten } from "@/domains/journal/entries";
import { habitBoard } from "@/domains/journal/habits";
import { readinessSuggestsLight } from "@/domains/sport/readiness";
import { getReadiness } from "@/domains/sport/readiness-store";
import { listWorkouts, rotationState } from "@/domains/sport/workouts";
import { getMonthlyIdea } from "@/domains/halloffame/ideas";
import { listTrophies } from "@/domains/halloffame/trophies";
import { countdown, formatDateRange } from "@/domains/travel/format";
import { listTrips } from "@/domains/travel/trips";
import { listNotes } from "@/domains/notes/notes";
import { quoteOfDay } from "@/domains/notes/quotes";
import { GARDEN_ACTIONS, MONTHS, gardenWork } from "@/domains/homestead/format";
import { listListings } from "@/domains/homestead/land";
import { listPlants } from "@/domains/homestead/plants";
import { listBooks } from "@/domains/inventory/books";
import { warrantyState } from "@/domains/inventory/format";
import { listLoans } from "@/domains/inventory/loans";
import { listObjects } from "@/domains/inventory/objects";
import { homeSummary } from "@/domains/home/entities";
import { activeAwayPlans } from "@/domains/home/away";
import { listResume } from "@/domains/streameo/watch";
import { mediaLabel } from "@/domains/streameo/format";
import { homeAssistantReady } from "@/connectors/home-accounts";
import { weatherBaseUrl } from "@/lib/env";
import { CONNECTOR_CATALOG } from "@/connectors/registry";
import { listConnectors } from "@/connectors/store";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Cockpit" };

/**
 * Cockpit : uniquement des données réelles — briefing du matin et météo,
 * propositions à valider, mails à traiter, colis, méga hub (lot 2) ; agenda
 * du jour et de la semaine, trois priorités, capture rapide (lot 1) ; prises
 * du jour (sans aucun nom), anniversaires, documents à renouveler, courses
 * (lot 3) ; finances (lot 4) ; séance du jour, habitudes et journal du soir
 * (lot 5) ; prochain voyage, derniers trophées et idée du mois (lot 6) ;
 * citation du jour et notes épinglées, travaux du potager et nouveaux
 * terrains (lot 7) ; lecture en cours, prêts et garanties (lot 8) ; santé du système, notifications, événements, contextes,
 * sécurité, feuille de route (socle). Un widget n'apparaît que si son module est actif.
 */
export default async function CockpitPage() {
  const session = await requireOwnerPage();
  const pool = getPool();
  const thresholds = healthThresholds();
  const today = localDate();
  const monday = startOfWeek(today);
  const [
    checks,
    worker,
    notifications,
    events,
    contexts,
    counts,
    modules,
    connectors,
    categories,
    todayEvents,
    weekEvents,
    priorities,
    taskCounts,
    aiSettings,
  ] = await Promise.all([
    listChecks(pool),
    checkWorker(pool, thresholds.workerMaxSilenceSeconds),
    listNotifications(pool, { unreadOnly: true, limit: 5 }),
    listEvents(pool, { limit: 8 }),
    listContexts(pool),
    countItemsByContext(pool),
    listModules(pool),
    listConnectors(pool),
    listCategories(pool),
    listOccurrences(pool, startOfLocalDay(today), startOfLocalDay(addDays(today, 1))),
    listOccurrences(pool, startOfLocalDay(monday), startOfLocalDay(addDays(monday, 7))),
    topPriorities(pool, today, 3),
    countTaskViews(pool, today),
    getAiSettings(pool),
  ]);
  const agendaOn = modules.find((m) => m.id === "agenda")?.enabled ?? false;
  const tasksOn = modules.find((m) => m.id === "taches")?.enabled ?? false;
  const mailsOn = modules.find((m) => m.id === "mails")?.enabled ?? false;
  const assistantOn = modules.find((m) => m.id === "assistant")?.enabled ?? false;
  const hubOn = modules.find((m) => m.id === "mega-hub")?.enabled ?? false;
  const crmOn = modules.find((m) => m.id === "crm")?.enabled ?? false;
  const healthOn = modules.find((m) => m.id === "sante")?.enabled ?? false;
  const documentsOn = modules.find((m) => m.id === "documents")?.enabled ?? false;
  const financesOn = modules.find((m) => m.id === "finances")?.enabled ?? false;
  const sportOn = modules.find((m) => m.id === "sport")?.enabled ?? false;
  const journalOn = modules.find((m) => m.id === "journal")?.enabled ?? false;
  const travelOn = modules.find((m) => m.id === "voyages")?.enabled ?? false;
  const hallOn = modules.find((m) => m.id === "hall-of-fame")?.enabled ?? false;
  const notesOn = modules.find((m) => m.id === "notes")?.enabled ?? false;
  const homesteadOn = modules.find((m) => m.id === "homestead")?.enabled ?? false;
  const inventoryOn = modules.find((m) => m.id === "inventaire")?.enabled ?? false;
  const homeOn = modules.find((m) => m.id === "maison-streameo")?.enabled ?? false;
  // Lot 2 : chaque widget ne lit que si son module est actif (la météo, gratuite, attend 3 s au plus).
  const [briefing, weather, proposals, mails, mailCounts, parcels, hub, hubTop] = await Promise.all([
    assistantOn ? getBriefing(pool, "morning", today) : null,
    assistantOn ? fetchWeather(aiSettings.weather, { baseUrl: weatherBaseUrl() }) : null,
    assistantOn ? listProposals(pool, { status: "proposed", limit: 3 }) : [],
    mailsOn ? topMails(pool, 4) : [],
    mailsOn ? countMailViews(pool) : null,
    mailsOn ? listOpenParcels(pool, today) : [],
    hubOn ? hubCounts(pool, today) : null,
    hubOn ? listHubEntries(pool, { limit: 3 }, today) : [],
  ]);
  // Lot 3 : les prises se lisent SANS le trousseau (aucun nom), les anniversaires des 14 prochains jours.
  const now = new Date();
  const [slots, birthdays, expiring, shopping, budgets] = await Promise.all([
    healthOn ? daySchedule(pool, today) : [],
    crmOn ? listPeople(pool, { birthdayWithinDays: 14, sort: "birthday" }, now) : [],
    documentsOn ? countExpiringDocuments(pool, today) : null,
    healthOn ? countOpenShopping(pool) : 0,
    // Lot 4 : soldes et transactions à classer (rien n'est demandé à Actual ici).
    financesOn ? listBudgets(pool) : [],
  ]);
  // Lot 5 : la séance du jour (rotation, forme du jour sans aucune mesure), les habitudes et le journal du soir.
  const [rotation, readiness, weekWorkouts, habits, written] = await Promise.all([
    sportOn ? rotationState(pool, today) : null,
    sportOn ? getReadiness(pool, today) : null,
    sportOn ? listWorkouts(pool, { from: monday, to: today, status: "done" }) : [],
    journalOn ? habitBoard(pool, today) : [],
    journalOn ? isWritten(pool, today) : true,
  ]);
  // Lot 6 : le voyage en cours ou le prochain, les derniers trophées et l'idée du mois.
  const [trips, lastTrophies, idea] = await Promise.all([
    travelOn ? listTrips(pool, today) : [],
    hallOn ? listTrophies(pool, { limit: 3 }) : [],
    hallOn ? getMonthlyIdea(pool, today.slice(0, 7)) : null,
  ]);
  // Lot 7 : la citation du jour, les notes épinglées, le potager du mois et les terrains à regarder.
  const [quote, recentNotes, plants, listings] = await Promise.all([
    notesOn ? quoteOfDay(pool, today) : null,
    notesOn ? listNotes(pool, { limit: 5 }) : [],
    homesteadOn ? listPlants(pool) : [],
    homesteadOn ? listListings(pool) : [],
  ]);
  // Lot 8 : le livre en cours, les prêts ouverts et les garanties qui finissent.
  const [readingBooks, openLoans, inventoryObjects] = await Promise.all([
    inventoryOn ? listBooks(pool, { status: "reading" }) : [],
    inventoryOn ? listLoans(pool, { open: true }) : [],
    inventoryOn ? listObjects(pool) : [],
  ]);
  // Lot 9 : la maison (copie de Home Assistant), la reprise de Streameo, les modes absence prévus.
  const [homeReady, house, resume, awayPlans] = await Promise.all([
    homeOn ? homeAssistantReady(pool) : false,
    homeOn ? homeSummary(pool) : null,
    homeOn ? listResume(pool) : [],
    homeOn ? activeAwayPlans(pool, today) : [],
  ]);
  const lateLoans = openLoans.filter((l) => l.dueOn && l.dueOn < today);
  const endingWarranties = inventoryObjects.filter((o) => warrantyState(o.warrantyUntil, today) === "ending");
  const pinnedNotes = recentNotes.filter((n) => n.pinned).slice(0, 3);
  const month = Number(today.slice(5, 7));
  const garden = gardenWork(plants, month);
  const newListings = listings.filter((l) => l.status === "new").length;
  const nextTrip = trips.find((t) => t.status === "ongoing") ?? trips.find((t) => t.status === "upcoming") ?? null;
  const plan = rotation?.plan ?? null;
  const lightSession = Boolean(readiness && readinessSuggestsLight(readiness.level));
  const habitsLeft = habits.filter((h) => h.scheduled && h.state === "none").length;
  const toClassify = budgets.reduce((n, b) => n + b.toClassify, 0);
  const duePrises = slots.filter((s) => s.pending > 0 && s.at <= now).reduce((n, s) => n + s.pending, 0);
  const week = Array.from({ length: 7 }, (_, i) => addDays(monday, i)).map((day) => ({
    day,
    events: weekEvents.filter((o) => (o.allDay ? localDate(o.start) <= day && day < localDate(o.end) : localDate(o.start) === day)),
  }));
  const nextEvent = todayEvents.find((o) => !o.allDay && o.end > new Date());

  const systemRows: { name: CheckName; status: Status; message: string }[] = [
    ...checks.map((c) => ({ name: c.name, status: c.status as Status, message: c.message })),
    { name: worker.name, status: worker.status, message: worker.message },
  ];
  const problems = systemRows.filter((r) => r.status === "warning" || r.status === "critical");
  const totalItems = [...counts.values()].reduce((a, b) => a + b, 0);
  const nextLot = modules.filter((m) => m.status === "à venir").sort((a, b) => a.lot - b.lot)[0]?.lot;
  const firstName = session.name.split(" ")[0] ?? session.name;

  const summary = [
    problems.length === 0
      ? "Tous les systèmes répondent."
      : `${problems.length} point${problems.length > 1 ? "s" : ""} à surveiller dans la santé du système.`,
    agendaOn && nextEvent ? `Prochain rendez-vous : ${nextEvent.title} à ${localTime(nextEvent.start)}.` : "",
    tasksOn && taskCounts.aujourdhui > 0 ? `${taskCounts.aujourdhui} tâche${taskCounts.aujourdhui > 1 ? "s" : ""} pour aujourd'hui.` : "",
    tasksOn && taskCounts["a-trier"] > 0 ? `${taskCounts["a-trier"]} capture${taskCounts["a-trier"] > 1 ? "s" : ""} à trier.` : "",
    mailCounts && mailCounts["a-traiter"] > 0 ? `${mailCounts["a-traiter"]} mail${mailCounts["a-traiter"] > 1 ? "s" : ""} à traiter.` : "",
    proposals.length > 0 ? `${proposals.length} proposition${proposals.length > 1 ? "s" : ""} à valider.` : "",
    duePrises > 0 ? `${duePrises} prise${duePrises > 1 ? "s" : ""} à confirmer.` : "",
    lateLoans.length > 0 ? `${lateLoans.length} prêt${lateLoans.length > 1 ? "s" : ""} en retard.` : "",
    house && house.openings > 0 ? `${house.openings} ouverture${house.openings > 1 ? "s" : ""} à la maison (porte, fenêtre ou volet).` : "",
    toClassify > 0 ? `${toClassify} transaction${toClassify > 1 ? "s" : ""} à classer.` : "",
    plan?.kind === "planned" ? `Séance prévue : ${plan.routine.name}${lightSession ? " (version allégée proposée)" : ""}.` : "",
    rotation && rotation.pending.length > 0 ? "Une arrivée à la salle attend ta confirmation." : "",
    habitsLeft > 0 ? `${habitsLeft} habitude${habitsLeft > 1 ? "s" : ""} à cocher.` : "",
    nextTrip?.status === "upcoming" && nextTrip.startsOn && nextTrip.startsOn <= addDays(today, 30)
      ? `Départ pour ${nextTrip.title} ${countdown(today, nextTrip.startsOn)}.`
      : "",
    birthdays[0]?.nextBirthday?.inDays === 0 ? `Anniversaire aujourd'hui : ${birthdays[0].displayName}.` : "",
    expiring && expiring.expired > 0
      ? `${expiring.expired} document${expiring.expired > 1 ? "s" : ""} expiré${expiring.expired > 1 ? "s" : ""}.`
      : "",
    notifications.length > 0
      ? `${notifications.length} notification${notifications.length > 1 ? "s" : ""} non lue${notifications.length > 1 ? "s" : ""}.`
      : "",
    nextLot ? `Le lot ${nextLot} ajoutera la suite.` : "",
  ].filter(Boolean);

  const activeConnectors = connectors.filter((c) => c.enabled).length;

  return (
    <div className="g">
      {/* Titre de page pour les lecteurs d'écran : le cockpit n'affiche que des panneaux. */}
      <h1 className="sr">Cockpit</h1>
      <Panel id="sylas" title="SYLAS" aside={<b>{problems.length ? "En alerte" : "En veille"}</b>}>
        <Orb state={problems.some((p) => p.status === "critical") ? "thinking" : "idle"} />
        <p style={{ fontSize: 15, lineHeight: 1.55, marginBottom: 16 }}>
          {greeting()} {firstName}. {summary.join(" ")}
        </p>
        <div className="cluster">
          {assistantOn && (
            <Link className="btn primary" href="/assistant">
              Parler à SYLAS
            </Link>
          )}
          <Link className="btn" href="/taches">
            Tâches
          </Link>
          <Link className="btn" href="/agenda">
            Agenda
          </Link>
          {mailsOn && (
            <Link className="btn" href="/mails">
              Mails
            </Link>
          )}
        </div>
      </Panel>

      {assistantOn && (
        <Panel
          id="briefing"
          title="Briefing du matin"
          span={8}
          aside={briefing ? <ListenButton text={briefing.content} /> : <span>6 h 30</span>}
        >
          {weather && <p className="mono tiny soft">{weatherSentence(weather)}</p>}
          {briefing ? (
            <div className="prose">{briefing.content}</div>
          ) : (
            <Empty>
              Le briefing du jour s&apos;écrit à 6 h 30
              {aiSettings.keySource ? "" : " (il faut d'abord une clé Claude : Réglages › IA)"}.{" "}
              <Link href="/automatisations#briefing-du-matin">Le lancer maintenant</Link>.
            </Empty>
          )}
          <Link className="lnk" href="/assistant/textes">
            Briefings et revues →
          </Link>
        </Panel>
      )}

      {proposals.length > 0 && (
        <Panel id="propositions" title="À valider" aside={<Link href="/assistant#propositions">Tout voir</Link>}>
          <div className="stack" style={{ gap: 8 }}>
            {proposals.map((p) => (
              <ProposalCard key={p.id} proposal={{ id: p.id, summary: p.summary, source: p.source, status: p.status, error: p.error }} />
            ))}
          </div>
        </Panel>
      )}

      {mailsOn && (
        <Panel id="mails" title="Mails à traiter" aside={mailCounts ? <b>{mailCounts["a-traiter"]}</b> : undefined}>
          <MailList mails={mails} today={today} empty="Aucun mail n'attend ta réponse ni une action." compact />
          <Link className="lnk" href="/mails">
            Boîte unifiée →
          </Link>
        </Panel>
      )}

      {mailsOn && parcels.length > 0 && (
        <Panel id="colis" title="Colis" aside={<b>{parcels.length}</b>}>
          <ul className="list" style={{ gap: 8 }}>
            {parcels.slice(0, 5).map((p) => (
              <li key={p.itemId} className="row">
                <span>{p.title}</span>
                <span className="mono tiny">
                  {p.status === "delivered" && p.returnUntil
                    ? `Retour ≤ ${formatDay(p.returnUntil)}`
                    : p.expectedOn
                      ? `Attendu ${formatDay(p.expectedOn)}`
                      : "En route"}
                </span>
              </li>
            ))}
          </ul>
          <Link className="lnk" href="/mails?vue=commandes#colis">
            Tous les colis →
          </Link>
        </Panel>
      )}

      {hubOn && hub && (
        <Panel id="hub" title="Méga hub" aside={<b>{hub.openTasks + hub.openRequests} ouverts</b>}>
          <p className="tiny soft">
            {hub.urgentTasks} urgente(s) · {hub.overdueTasks} en retard · {hub.newRequests} nouvelle(s) demande(s)
          </p>
          {hubTop.length === 0 ? (
            <Empty>Rien d&apos;ouvert dans les applications (ou aucune application branchée).</Empty>
          ) : (
            <ul className="list" style={{ gap: 8 }}>
              {hubTop.map((e) => (
                <li key={e.itemId}>
                  <span className="mono tiny muted">{e.appLabel} · </span>
                  {e.title}
                </li>
              ))}
            </ul>
          )}
          <Link className="lnk" href="/hub">
            Ouvrir le méga hub →
          </Link>
        </Panel>
      )}

      {healthOn && slots.length > 0 && (
        <Panel id="prises" title="Prises du jour" aside={<b>{slots.reduce((n, s) => n + s.pending, 0)} à prendre</b>}>
          <SlotList
            date={today}
            now={now.toISOString()}
            slots={slots.map((s) => ({ time: s.time, at: s.at.toISOString(), pending: s.pending, total: s.entries.length }))}
          />
          <Link className="lnk" href="/sante/prises">
            Détail des prises →
          </Link>
        </Panel>
      )}

      {crmOn && birthdays.length > 0 && (
        <Panel id="anniversaires" title="Anniversaires" aside={<b>{birthdays.length}</b>}>
          <ul className="list" style={{ gap: 6 }}>
            {birthdays.slice(0, 5).map((p) => (
              <li key={p.id} className="row">
                <Link href={`/contacts/${p.id}`}>{p.displayName}</Link>
                <span className="mono tiny" data-tone={p.nextBirthday!.inDays === 0 ? "warning" : undefined}>
                  {p.nextBirthday!.inDays === 0 ? "Aujourd'hui" : formatDay(p.nextBirthday!.date)}
                  {p.nextBirthday!.age ? ` · ${p.nextBirthday!.age} ANS` : ""}
                </span>
              </li>
            ))}
          </ul>
          <Link className="lnk" href="/contacts?vue=anniversaires">
            Tous les anniversaires →
          </Link>
        </Panel>
      )}

      {((expiring && expiring.expired + expiring.soon > 0) || shopping > 0) && (
        <Panel id="pratique" title="À ne pas oublier">
          <ul className="list" style={{ gap: 6 }}>
            {expiring && expiring.expired + expiring.soon > 0 && (
              <li className="row">
                <Link href="/documents?expire=1">Documents à renouveler</Link>
                <span className="mono tiny" data-tone={expiring.expired ? "critical" : "warning"}>
                  {expiring.expired ? `${expiring.expired} expiré${expiring.expired > 1 ? "s" : ""}` : `${expiring.soon} bientôt`}
                </span>
              </li>
            )}
            {shopping > 0 && (
              <li className="row">
                <Link href="/courses">Liste de courses</Link>
                <span className="mono tiny">
                  {shopping} article{shopping > 1 ? "s" : ""}
                </span>
              </li>
            )}
          </ul>
        </Panel>
      )}

      {sportOn && rotation && (
        <Panel id="sport" title="Sport" aside={<Link href="/sport">Tout voir</Link>}>
          <div className="stack" style={{ gap: 8 }}>
            {plan?.kind === "none" && <Empty>Pas encore de rotation : crée tes séances dans Sport › Plan.</Empty>}
            {plan?.kind === "planned" && (
              <p>
                Séance prévue : <strong>{plan.routine.name}</strong>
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
            {lightSession && plan && (plan.kind === "planned" || plan.kind === "next") && (
              <p className="tiny warn">Version allégée proposée aujourd&apos;hui.</p>
            )}
            {rotation.pending.slice(0, 1).map((w) => (
              <div key={w.id} className="stack" style={{ gap: 4 }}>
                <p className="tiny">
                  Arrivée à {w.place ?? "la salle"} à {formatTime(w.arrivedAt ?? w.startedAt)} : à confirmer.
                </p>
                <PendingWorkoutActions id={w.id} label={`arrivée de ${formatTime(w.arrivedAt ?? w.startedAt)}`} />
              </div>
            ))}
            <p className="mono tiny muted">
              {weekWorkouts.length} séance{weekWorkouts.length > 1 ? "s" : ""} cette semaine
            </p>
          </div>
        </Panel>
      )}

      {journalOn && (
        <Panel id="journal-du-jour" title="Journal du jour" aside={<Link href="/journal">{written ? "Écrit" : "À écrire"}</Link>}>
          {habits.length === 0 ? (
            <Empty>
              Aucune habitude. <Link href="/journal/habitudes">Crée-les</Link> ou importe-les de Notion.
            </Empty>
          ) : (
            <HabitChecklist
              day={today}
              habits={habits
                .filter((h) => h.scheduled)
                .slice(0, 6)
                .map((h) => ({
                  id: h.habit.id,
                  name: h.habit.name,
                  state: h.state,
                  automatic: h.automatic,
                  scheduled: h.scheduled,
                  detail: [describeFrequency(h.habit), h.streak.value ? `série de ${describeStreak(h.streak)}` : ""]
                    .filter(Boolean)
                    .join(" · "),
                }))}
            />
          )}
          <Link className="lnk" href="/journal">
            {written ? "Relire le journal du jour →" : "Écrire le journal du jour →"}
          </Link>
        </Panel>
      )}

      {travelOn && (
        <Panel id="voyages" title="Voyages" aside={<Link href="/voyages">Tout voir</Link>}>
          {nextTrip ? (
            <div className="stack" style={{ gap: 6 }}>
              <p>
                {nextTrip.status === "ongoing" ? "En voyage : " : "Prochain voyage : "}
                <Link href={`/voyages/${nextTrip.id}`}>{nextTrip.title}</Link>
              </p>
              {nextTrip.startsOn && nextTrip.endsOn && (
                <p className="mono tiny muted">
                  {formatDateRange(nextTrip.startsOn, nextTrip.endsOn)}
                  {nextTrip.status === "upcoming" ? ` · ${countdown(today, nextTrip.startsOn)}` : ""}
                </p>
              )}
            </div>
          ) : (
            <Empty>
              Aucun voyage prévu. <Link href="/voyages">Prépare le prochain</Link>.
            </Empty>
          )}
        </Panel>
      )}

      {hallOn && (
        <Panel id="hall-of-fame" title="Hall of Fame" aside={<Link href="/hall-of-fame">Tout voir</Link>}>
          {lastTrophies.length === 0 && !idea ? (
            <Empty>Pas encore de trophée : le premier record ou le premier nouveau pays en apportera.</Empty>
          ) : (
            <ul className="list" style={{ gap: 6 }}>
              {lastTrophies.map((t) => (
                <li key={t.id} className="row">
                  <Link href={`/hall-of-fame#trophee-${t.id}`}>{t.title}</Link>
                  <span className="mono tiny">{formatDay(t.earnedOn)}</span>
                </li>
              ))}
              {idea && (
                <li className="tiny soft">
                  Idée du mois : <Link href="/hall-of-fame/bucket-list">{idea.title}</Link>
                </li>
              )}
            </ul>
          )}
        </Panel>
      )}

      {notesOn && (
        <Panel id="notes" title="Notes" aside={<Link href="/notes">Tout voir</Link>}>
          <div className="stack" style={{ gap: 10 }}>
            {quote ? (
              <figure className="quote">
                <blockquote>{quote.text}</blockquote>
                {quote.author && <figcaption className="tiny soft">— {quote.author}</figcaption>}
              </figure>
            ) : (
              <Empty>
                Pas encore de citation. <Link href="/notes/citations">En ajouter</Link>.
              </Empty>
            )}
            {pinnedNotes.length > 0 && (
              <ul className="list" style={{ gap: 6 }}>
                {pinnedNotes.map((n) => (
                  <li key={n.id}>
                    <Link href={`/notes/${n.id}`}>{n.title}</Link>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </Panel>
      )}

      {homesteadOn && (
        <Panel id="homestead" title="Homestead" aside={<Link href="/homestead">Tout voir</Link>}>
          {plants.length === 0 && listings.length === 0 ? (
            <Empty>
              Rien encore : <Link href="/homestead/potager">ajoute une plante</Link> ou <Link href="/homestead/terrains">un terrain</Link>.
            </Empty>
          ) : (
            <ul className="list" style={{ gap: 6 }}>
              {(Object.keys(GARDEN_ACTIONS) as (keyof typeof GARDEN_ACTIONS)[]).map((action) =>
                garden[action].length > 0 ? (
                  <li key={action} className="row">
                    <span>
                      {GARDEN_ACTIONS[action].verb} en {MONTHS[month - 1]}
                    </span>
                    <Link className="mono tiny" href="/homestead/potager">
                      {garden[action].length} plante{garden[action].length > 1 ? "s" : ""}
                    </Link>
                  </li>
                ) : null,
              )}
              {garden.sow.length + garden.plant.length + garden.harvest.length === 0 && (
                <li className="tiny soft">Rien à semer, planter ni récolter en {MONTHS[month - 1]}.</li>
              )}
              {newListings > 0 && (
                <li className="row">
                  <span>Terrains à regarder</span>
                  <Link className="mono tiny" href="/homestead/terrains">
                    {newListings} nouveau{newListings > 1 ? "x" : ""}
                  </Link>
                </li>
              )}
            </ul>
          )}
        </Panel>
      )}

      {inventoryOn && (readingBooks.length > 0 || openLoans.length > 0 || endingWarranties.length > 0) && (
        <Panel id="inventaire" title="Inventaire" aside={<Link href="/inventaire">Tout voir</Link>}>
          <ul className="list" style={{ gap: 6 }}>
            {readingBooks.slice(0, 2).map((b) => (
              <li key={b.id} className="row">
                <span>En cours</span>
                <Link href={`/inventaire/livres/${b.id}`}>{b.title}</Link>
              </li>
            ))}
            {openLoans.length > 0 && (
              <li className="row">
                <span>Prêts en cours</span>
                <Link className="mono tiny" href="/inventaire/prets" data-tone={lateLoans.length ? "critical" : undefined}>
                  {openLoans.length}
                  {lateLoans.length ? ` · ${lateLoans.length} EN RETARD` : ""}
                </Link>
              </li>
            )}
            {endingWarranties.length > 0 && (
              <li className="row">
                <span>Garanties qui finissent</span>
                <Link className="mono tiny" href="/inventaire#garanties">
                  {endingWarranties.length}
                </Link>
              </li>
            )}
          </ul>
        </Panel>
      )}

      {homeOn && (homeReady || resume.length > 0 || awayPlans.length > 0) && (
        <Panel id="maison" title="Maison et Streameo" aside={<Link href="/maison">Tout voir</Link>}>
          <ul className="list" style={{ gap: 6 }}>
            {house && homeReady && (
              <li className="row">
                <span>Lumières allumées</span>
                <Link className="mono tiny" href="/maison">
                  {house.lightsOn}
                </Link>
              </li>
            )}
            {house && homeReady && house.openings > 0 && (
              <li className="row">
                <span>Ouvertures</span>
                <Link className="mono tiny" href="/maison" data-tone="warning">
                  {house.openings}
                </Link>
              </li>
            )}
            {awayPlans.slice(0, 1).map((p) => (
              <li key={p.tripId} className="row">
                <span>Mode absence</span>
                <Link href="/maison#absence">{p.tripTitle}</Link>
              </li>
            ))}
            {resume.slice(0, 2).map((w) => (
              <li key={w.id} className="row">
                <span>Reprendre</span>
                <Link href="/streameo">{mediaLabel(w)}</Link>
              </li>
            ))}
          </ul>
        </Panel>
      )}

      {budgets.length > 0 && (
        <Panel id="finances" title="Finances" aside={<Link href="/finances">Tout voir</Link>}>
          <ul className="list" style={{ gap: 6 }}>
            {budgets.map((b) => (
              <li key={b.connectorId} className="row">
                <span>
                  {b.name}
                  {b.toClassify > 0 && (
                    <Link className="tiny" href={`/finances/transactions?budget=${b.connectorId}&vue=a-classer`}>
                      {" "}
                      · {b.toClassify} à classer
                    </Link>
                  )}
                </span>
                <span className="mono tiny" data-tone={b.status === "needs_auth" || b.status === "error" ? "critical" : undefined}>
                  {b.status === "needs_auth" || b.status === "error" ? "En panne" : formatCents(b.balanceCents)}
                </span>
              </li>
            ))}
          </ul>
        </Panel>
      )}

      {agendaOn && (
        <Panel id="aujourdhui" title="Aujourd'hui" aside={<b>{formatDay(today)}</b>}>
          {todayEvents.length === 0 ? (
            <Empty>
              Aucun événement aujourd&apos;hui
              {connectors.some((c) => c.kind === "icloud-caldav")
                ? "."
                : " (Apple Calendar n'est pas encore connecté : Réglages › Agenda)."}
            </Empty>
          ) : (
            <ul className="list" style={{ gap: 10 }}>
              {todayEvents.map((o) => (
                <li key={`${o.eventId}-${o.start.toISOString()}`} className="row">
                  <Link
                    href={
                      o.recurring
                        ? `/agenda/evenements/${o.eventId}?occurrence=${o.start.toISOString()}`
                        : `/agenda/evenements/${o.eventId}`
                    }
                    style={{ color: o.status === "cancelled" ? "var(--muted)" : undefined }}
                  >
                    {o.status === "cancelled" ? <s>{o.title}</s> : o.title}
                  </Link>
                  <span className="mono tiny" style={{ whiteSpace: "nowrap" }}>
                    {o.contextLabel && <ContextChip label={o.contextLabel} color={o.contextColor} />}{" "}
                    {o.allDay ? "Journée" : localTime(o.start)}
                  </span>
                </li>
              ))}
            </ul>
          )}
          <Link className="lnk" href="/agenda">
            Agenda de la semaine →
          </Link>
        </Panel>
      )}

      {tasksOn && (
        <Panel
          id="priorites"
          title="Trois priorités"
          aside={taskCounts.aujourdhui ? <b>{taskCounts.aujourdhui} pour aujourd&apos;hui</b> : undefined}
        >
          <TaskList tasks={priorities.map(toTaskItem)} today={today} empty="Aucune tâche active : tout est sous contrôle." />
          <Link className="lnk" href="/taches">
            Toutes les tâches →
          </Link>
        </Panel>
      )}

      {tasksOn && (
        <Panel
          id="capture"
          title="Capture rapide"
          aside={taskCounts["a-trier"] ? <Link href="/taches?vue=a-trier">{taskCounts["a-trier"]} à trier</Link> : undefined}
        >
          <QuickAdd today={today} contexts={contexts} categories={categories} destination="inbox" label="Une idée, une chose à faire" />
        </Panel>
      )}

      {agendaOn && (
        <Panel id="semaine" title="Semaine" span={8} aside={<Link href="/agenda">Ouvrir l&apos;agenda</Link>}>
          <ol className="week-strip">
            {week.map(({ day, events: dayEvents }) => (
              <li key={day} data-today={day === today || undefined}>
                <span className="mono tiny">{formatDay(day)}</span>
                <span className="big" style={{ fontSize: 22 }}>
                  {dayEvents.length}
                  <span className="sr"> événement{dayEvents.length > 1 ? "s" : ""}</span>
                </span>
                <ul>
                  {dayEvents.slice(0, 3).map((o) => (
                    <li
                      key={`${o.eventId}-${o.start.toISOString()}`}
                      className="tiny"
                      style={{ "--chip": o.contextColor ?? undefined } as CSSProperties}
                    >
                      {o.allDay ? "" : `${localTime(o.start)} `}
                      {o.title}
                    </li>
                  ))}
                  {dayEvents.length > 3 && <li className="tiny muted">+{dayEvents.length - 3}</li>}
                </ul>
              </li>
            ))}
          </ol>
        </Panel>
      )}

      <Panel
        id="systeme"
        title="Système"
        aside={
          <b>
            {systemRows.filter((r) => r.status === "ok").length} / {systemRows.length} OK
          </b>
        }
      >
        {checks.length === 0 && (
          <div className="alert" data-tone="warning" style={{ marginBottom: 12 }}>
            Aucune sonde enregistrée : le worker (npm run worker) ne tourne pas encore.
          </div>
        )}
        <ul className="list" style={{ gap: 10 }}>
          {systemRows.map((row) => (
            <li key={row.name} className="row">
              <span>{CHECK_LABELS[row.name]}</span>
              <span className="mono tiny" style={{ textAlign: "right" }}>
                <StatusDot status={row.status} label={row.message} />
              </span>
            </li>
          ))}
        </ul>
      </Panel>

      <Panel
        id="notifications"
        title="Notifications"
        aside={
          notifications.length ? (
            <b>
              {notifications.length} non lue{notifications.length > 1 ? "s" : ""}
            </b>
          ) : (
            "À jour"
          )
        }
      >
        {notifications.length === 0 ? (
          <Empty>Rien de nouveau. Les alertes importantes arrivent aussi sur ton iPhone (Réglages › Notifications).</Empty>
        ) : (
          <div className="stack">
            <ul className="list" style={{ gap: 10 }}>
              {notifications.map((n) => (
                <li key={n.id}>
                  <div className="row">
                    <span>
                      <span
                        className="dot"
                        data-status={n.level === "critical" ? "critical" : n.level === "warning" ? "warning" : "ok"}
                        aria-hidden="true"
                      />
                      {n.href ? <Link href={n.href}>{n.title}</Link> : n.title}
                    </span>
                    <span className="mono muted tiny">{formatAgo(n.created_at)}</span>
                  </div>
                  {n.body && (
                    <p className="muted" style={{ marginTop: 4 }}>
                      {n.body}
                    </p>
                  )}
                </li>
              ))}
            </ul>
            <MarkAllRead />
          </div>
        )}
      </Panel>

      <Panel id="evenements" title="Événements" aside="Journal de SYLAS" span={5}>
        {events.length === 0 ? (
          <Empty>Le journal est vide. Chaque élément créé, lien ajouté ou synchronisation y laissera une ligne.</Empty>
        ) : (
          <ol className="log">
            {events.map((e) => (
              <li key={e.id}>
                <span className="muted">{formatTime(e.occurred_at)}</span>
                <span className="acc">{isEventType(e.type) ? EVENT_LABELS[e.type] : e.type}</span>
                <span>{e.item_title ?? describePayload(e.payload)}</span>
              </li>
            ))}
          </ol>
        )}
        <Link className="lnk" href="/reglages/journaux">
          Tout le journal →
        </Link>
      </Panel>

      <Panel id="contextes" title="Contextes" aside={`${totalItems} élément${totalItems > 1 ? "s" : ""}`} span={3}>
        <ul className="list" style={{ gap: 10 }}>
          {contexts.map((c) => (
            <li key={c.id} className="row">
              <ContextChip label={c.label} color={c.color} />
              <span className="mono">{counts.get(c.id) ?? 0}</span>
            </li>
          ))}
        </ul>
        <Link className="lnk" href="/reglages/contextes">
          Gérer les contextes →
        </Link>
      </Panel>

      <Panel id="securite" title="Sécurité" aside={<b>Passkey + TOTP</b>}>
        <ul className="list" style={{ gap: 10 }}>
          <li className="row">
            <span>Passkeys</span>
            <span className="mono">{session.security.passkeys}</span>
          </li>
          <li className="row">
            <span>Second facteur (TOTP)</span>
            <StatusDot
              status={session.security.twoFactorEnabled ? "ok" : "critical"}
              label={session.security.twoFactorEnabled ? "Actif" : "Inactif"}
            />
          </li>
          <li className="row">
            <span>Session ouverte</span>
            <span className="mono tiny">{formatAgo(session.sessionCreatedAt)}</span>
          </li>
          <li className="row">
            <span>Expire sans activité à</span>
            <span className="mono tiny">{formatTime(session.sessionExpiresAt)}</span>
          </li>
        </ul>
        <Link className="lnk" href="/reglages/securite">
          Passkeys et sessions →
        </Link>
      </Panel>

      <Panel id="feuille-de-route" title="Feuille de route" aside={`${modules.length} modules`} span={8}>
        <div className="table-wrap">
          <table className="table">
            <caption className="sr">Modules de SYLAS par lot</caption>
            <thead>
              <tr>
                <th scope="col">Lot</th>
                <th scope="col">Module</th>
                <th scope="col">État</th>
              </tr>
            </thead>
            <tbody>
              {modules
                // Tous les lots livrés : la liste entière.
                .filter((m) => m.lot <= (nextLot ?? 99) + 1)
                .map((m) => (
                  <tr key={m.id}>
                    <td className="mono">{m.lot}</td>
                    <td>{m.label}</td>
                    <td>
                      <StatusDot
                        status={m.status === "à venir" ? "unknown" : m.status === "en recette" ? "warning" : "ok"}
                        label={m.status}
                      />
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
        <Link className="lnk" href="/reglages/modules">
          Les 20 modules →
        </Link>
      </Panel>

      <Panel id="connecteurs" title="Connecteurs" aside={`${activeConnectors} actif${activeConnectors > 1 ? "s" : ""}`}>
        {connectors.length === 0 ? (
          <Empty>
            Aucun connecteur branché pour l&apos;instant ({CONNECTOR_CATALOG.length} prévus). Commence par Apple Calendar :{" "}
            <Link href="/reglages/agenda">Réglages › Agenda</Link>.
          </Empty>
        ) : (
          <ul className="list" style={{ gap: 10 }}>
            {connectors.map((c) => (
              <li key={c.id} className="row">
                <span>{c.label}</span>
                <StatusDot
                  status={c.status === "ok" ? "ok" : c.status === "never" ? "unknown" : c.status === "needs_auth" ? "warning" : "critical"}
                  label={formatAgo(c.last_success_at)}
                />
              </li>
            ))}
          </ul>
        )}
        <Link className="lnk" href="/connecteurs">
          Centre des connecteurs →
        </Link>
      </Panel>
    </div>
  );
}

const LEVEL_LABELS: Record<string, string> = { info: "Information", success: "Rétabli", warning: "À surveiller", critical: "Critique" };

function describePayload(payload: Record<string, unknown>): string {
  if (typeof payload.message === "string") return payload.message;
  if (typeof payload.level === "string") return LEVEL_LABELS[payload.level] ?? payload.level;
  if (typeof payload.connectorId === "string") return payload.connectorId;
  if (typeof payload.moduleId === "string") return payload.moduleId;
  return "—";
}
