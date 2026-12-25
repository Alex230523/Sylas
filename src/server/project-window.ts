import "server-only";
import { listOccurrences } from "@/domains/calendar/events";
import { allowanceTotals, listAllowanceCaps, listAllowances, metricHistory } from "@/domains/business/business";
import { personalIncome } from "@/domains/business/personal-income";
import {
  ALLOWANCE_KINDS,
  HISTORY_RANGES,
  allowanceProgress,
  sparkline,
  type AllowanceCap,
  type AllowanceKind,
  type AllowanceProgress,
  type HistoryRange,
} from "@/domains/business/format";
import { listHubApps, listHubEntries } from "@/domains/hub/hub";
import { listPeople } from "@/domains/crm/people";
import { listTasks } from "@/domains/tasks/tasks";
import { getNote, listNotes } from "@/domains/notes/notes";
import { threadsForProject } from "@/domains/messages/threads";
import { listConversations } from "@/domains/mail/conversations";
import { listDocuments } from "@/domains/documents/documents";
import { formatAgo } from "@/components/format";
import { listContexts } from "@/lib/contexts/contexts";
import { isProjectContext, personalSpaceHref } from "@/lib/contexts/projects";
import { listModules } from "@/lib/modules/settings";
import { addDays, localDate } from "@/lib/time";
import { buildPayouts, type PayoutsView } from "./project-payouts";
import { getProjectSettings, projectPilotage, type ProjectStatus } from "@/domains/business/projects";
import { PROJECT_FEATURES, changeSince, comparableChange, type SinceVisit, type WindowAction } from "@/domains/business/project-card";
import {
  isRoadmapTitle,
  monthlyTotals,
  parseRoadmap,
  techHealth,
  type MonthTotal,
  type RoadmapItem,
  type TechLine,
} from "@/domains/business/project-overview";
import { clubFigures, isMatch, seasonOf, type ClubFigures } from "@/domains/business/club";
import { clubFinance, type ClubFinance } from "@/domains/business/club-finance";
import {
  profileLinks,
  projectProfileLabel,
  todoOrder,
  todoState,
  type ProfileLink,
  type TodoState,
} from "@/domains/business/project-profile";
import { companyRevenue, repoSummary, supportRequests } from "@/domains/business/app-activity";
import { tasksFromDeadlines } from "@/domains/tasks/deadlines";
import { buildActivity, type ProjectActivity } from "./project-activity";
import { getKeyring, getPool } from "./runtime";

/**
 * Ce qu'une fenêtre de projet montre (lot 14B), lu une fois pour la page
 * `/projets/[id]` et pour la fenêtre ouverte depuis Aujourd'hui. Tout est
 * réel : un bloc sans données le dit, rien n'est inventé.
 */

export type TodoRow = {
  key: string;
  title: string;
  dueOn: string | null;
  dueTime: string | null;
  /** D'où vient la ligne (« Tâche », le nom de l'application) et, si elle en a une, l'adresse de sa source. */
  source: string;
  sourceHref: string | null;
  sourceExternal: boolean;
  href: string;
  /** Plan unique 33 : la ligne mène hors de SYLAS (une pull request sur GitHub). */
  external?: boolean;
  late: boolean;
  /** Plan unique 30 : l'état calculé, dit en mots. */
  state: TodoState;
};
export type KpiView = {
  key: string;
  label: string;
  value: number;
  unit: string | null;
  app: string;
  since: string | null;
  /** L'évolution sur chaque période : la fenêtre passe de l'une à l'autre sans rien relire. Écart seulement sur une série comparable. */
  ranges: Record<HistoryRange, { delta: number | null; percent: number | null; points: string }>;
};

/** Plan unique 30 : quatre indicateurs ; ceux de l'application d'abord, puis ce que SYLAS compte lui-même. */
export type Indicator =
  { kind: "app"; kpi: KpiView } | { kind: "count"; key: string; label: string; value: number; note: string; href: string | null };

export type ProjectWindowData = {
  context: { id: string; label: string; color: string | null };
  /** Plan unique 28 : statut et étoile du projet (sans ligne : actif, pas favori). */
  settings: { status: ProjectStatus; favorite: boolean; description: string | null; githubRepo: string | null };
  /** Plan unique 33 : l'activité d'une application vendue (Prêt) ; null pour les autres projets. */
  activity: ProjectActivity | null;
  /**
   * Plan unique 31 : la vie sportive d'un club (Tigerstorm) — saison en cours, chiffres envoyés par une
   * application (Parasport Manager), classement, prochain match. Null pour un projet qui n'est pas un club.
   */
  club: { season: string; figures: ClubFigures; nextMatch: { title: string; start: string; href: string } | null } | null;
  today: string;
  range: HistoryRange;
  /** Plan unique 29 : le formulaire qu'une action de carte demande d'ouvrir (`?action=`). */
  focus: WindowAction | null;
  todo: TodoRow[];
  nextEvent: { title: string; start: string; href: string } | null;
  appsConnected: number;
  kpis: KpiView[];
  indicators: Indicator[];
  /** Plan unique 30 : ce que le projet est (« Club », « Société »), et les liens de contexte de l'en-tête. */
  profile: string | null;
  links: ProfileLink[];
  allowances: {
    progress: AllowanceProgress[];
    missingCaps: AllowanceKind[];
    caps: AllowanceCap[];
    years: { kind: AllowanceKind; year: number; totalEur: number }[];
    recent: { id: string; kind: AllowanceKind; day: string; amountEur: number; note: string | null }[];
  } | null;
  /** Plan unique 32 : sponsors et subsides, le compte du club et la saison ; null sans financement ni bloc prévu. */
  funding: ClubFinance | null;
  /** Les fiches du CRM qu'un sponsor ou un subside peut désigner comme contact. */
  contacts: { id: string; name: string }[];
  /** Plan unique 34 : ce que la société verse à Alex, par exercice, à part des revenus de la société. */
  payouts: PayoutsView | null;
  /** Les notes rangées dans ce projet (17 décembre), les plus récentes d'abord ; null si le module Notes est éteint. */
  notes: { id: string; title: string; excerpt: string | null; pinned: boolean; updatedAt: string }[] | null;
  notesTotal: number;
  /**
   * Ce qui a bougé depuis la dernière ouverture de cette fenêtre (lu AVANT que l'ouverture en cours soit notée) ;
   * null à la première visite.
   */
  sinceVisit: SinceVisit | null;
  /** L'état technique connu de SYLAS (lecture du hub, dépôt GitHub) ; vide : le bloc ne s'affiche pas. */
  tech: TechLine[];
  /** La feuille de route, lue dans la note « Feuille de route » du projet ; null sans cette note. */
  roadmap: { noteId: string; items: RoadmapItem[] } | null;
  /** Les versements notés, mois par mois sur douze mois ; null si le projet n'a pas de versements. */
  payoutMonths: MonthTotal[] | null;
  /** Les derniers fils de mails rangés dans le projet ; null si le module Mails est éteint. */
  mails: { mailId: string; subject: string; from: string; receivedAt: string; unread: boolean }[] | null;
  mailsTotal: number;
  /** Discussions et groupes du projet (15B) ; null si le module Messages est éteint. */
  threads: Awaited<ReturnType<typeof threadsForProject>> | null;
  /** Les derniers documents rangés dans le projet ; null si le module Documents est éteint. */
  documents: { id: string; title: string; category: string; day: string | null }[] | null;
  documentsTotal: number;
};

export function parseRange(value: string | undefined): HistoryRange {
  return value && value in HISTORY_RANGES ? (value as HistoryRange) : "1m";
}

/**
 * Un ancien lien /projets/<id> d'une casquette qui n'est pas un projet :
 * l'adresse de l'espace qui gère ses données (agenda, Maison, Voyages…), sinon
 * null (projet, ou casquette inconnue).
 */
export async function personalContextRedirect(contextId: string): Promise<string | null> {
  const context = (await listContexts(getPool(), { includeArchived: true })).find((c) => c.id === contextId);
  return context && !isProjectContext(context) ? personalSpaceHref(context) : null;
}

export async function loadProjectWindow(
  contextId: string,
  range: HistoryRange,
  focus: WindowAction | null = null,
): Promise<ProjectWindowData | null> {
  const pool = getPool();
  const contexts = await listContexts(pool);
  const context = contexts.find((c) => c.id === contextId);
  // Une catégorie (Couple, Famille, Amis, Foyer, Vacances…) n'a pas de fenêtre de projet : la page redirige avant d'arriver ici.
  if (!context || !isProjectContext(context)) return null;
  const today = localDate();
  const year = Number(today.slice(0, 4));
  const modules = await listModules(pool);
  const hubOn = modules.find((m) => m.id === "mega-hub")?.enabled ?? false;
  const tasksOn = modules.find((m) => m.id === "taches")?.enabled ?? false;
  const crmOn = modules.find((m) => m.id === "crm")?.enabled ?? false;
  const notesOn = modules.find((m) => m.id === "notes")?.enabled ?? false;
  const mailsOn = modules.find((m) => m.id === "mails")?.enabled ?? false;
  const messagesOn = modules.find((m) => m.id === "messages")?.enabled ?? false;
  const documentsOn = modules.find((m) => m.id === "documents")?.enabled ?? false;
  // Les blocs propres à certains projets (défraiements, financements, versements) : project-card.ts.
  const features = PROJECT_FEATURES[contextId] ?? {};

  const [tasks, waitingTasks, apps, upcoming, funding, payouts, allowances, notes, settings, pilotage] = await Promise.all([
    tasksOn ? listTasks(pool, { view: "contextes", contextId, today, limit: 200 }) : [],
    // Plan unique 30 : les tâches en attente ont leur ligne, avec qui on attend.
    tasksOn ? listTasks(pool, { view: "en-attente", contextId, today, limit: 50 }) : [],
    hubOn ? listHubApps(pool) : [],
    listOccurrences(pool, new Date(), new Date(Date.now() + 60 * 86_400_000)),
    clubFinance(pool, contextId, seasonOf(today), today),
    personalIncome(pool, contextId, today),
    features.allowances ? listAllowances(pool, { from: `${year - 3}-01-01` }) : Promise.resolve([]),
    notesOn ? listNotes(pool, { contextId, limit: 200 }) : Promise.resolve(null),
    getProjectSettings(pool, contextId),
    projectPilotage(pool, [contextId], new Date()),
  ]);
  const myApps = apps.filter((a) => a.contextId === contextId && a.enabled);
  const now = new Date();
  const [hubEntries, history, revenue, requests, repo, fromDeadlines] = await Promise.all([
    Promise.all(myApps.map((a) => listHubEntries(pool, { app: a.appId, limit: 20 }, today))).then((lists) => lists.flat()),
    metricHistory(
      pool,
      myApps.map((a) => a.connectorId),
      // La tolérance du début d'une période d'un an (comparableChange) remonte un peu avant.
      addDays(today, -HISTORY_RANGES["1a"] - 40),
    ),
    features.activity ? companyRevenue(pool, contextId, today) : null,
    features.activity && hubOn
      ? supportRequests(
          pool,
          myApps.map((a) => a.appId),
          now,
        )
      : [],
    settings.githubRepo ? repoSummary(pool, settings.githubRepo, now) : null,
    tasksFromDeadlines(
      pool,
      [...tasks, ...waitingTasks].map((t) => t.id),
    ),
  ]);
  // Onglets Communication et Documents : les derniers rangés dans le projet ; seul le nom des conversations est déchiffré.
  const roadmapNote = notes?.find((n) => isRoadmapTitle(n.title)) ?? null;
  const [mailList, threads, documentList, roadmapBody] = await Promise.all([
    mailsOn ? listConversations(pool, { view: "tout", projectId: contextId, limit: 8 }) : null,
    messagesOn ? threadsForProject(pool, getKeyring(), contextId) : null,
    documentsOn ? listDocuments(pool, { contextId }, null, today) : null,
    roadmapNote ? getNote(pool, roadmapNote.id) : null,
  ]);

  const todo: TodoRow[] = [
    ...[...tasks, ...waitingTasks].map((t) => {
      const day = t.dueOn ?? t.plannedOn;
      return {
        key: t.id,
        title: t.title,
        dueOn: day,
        dueTime: t.dueTime,
        // Le contexte d'une tâche : sa liste dans Tâches › Projets, quand elle en a une ; une tâche née d'une
        // échéance récurrente (domaine, assurance…) est un rappel, lié à sa règle (plan unique 33).
        ...(fromDeadlines.has(t.id)
          ? { source: "Rappel · échéance récurrente", sourceHref: "/reglages/taches" }
          : {
              source: t.projectTitle ? `Tâche · ${t.projectTitle}` : "Tâche",
              sourceHref: t.projectId ? `/taches/projets/${t.projectId}` : null,
            }),
        sourceExternal: false,
        href: `/taches/${t.id}`,
        late: Boolean(day && day < today && t.status !== "waiting"),
        state: todoState({ status: t.status, dueOn: day, waitingFor: t.waitingFor }, today),
      };
    }),
    ...hubEntries.map((e) => ({
      key: e.itemId,
      title: e.title,
      dueOn: e.dueOn,
      dueTime: null,
      source: e.kind === "request" ? `Demande d'aide · ${e.origin === "mail" ? "mail" : e.appLabel}` : e.appLabel,
      // La source d'une entrée du méga hub : la page de l'application, quand elle la donne (adresse web seulement).
      sourceHref: e.url && /^https:\/\//.test(e.url) ? e.url : null,
      sourceExternal: true,
      href: `/elements/${e.itemId}`,
      late: Boolean(e.dueOn && e.dueOn < today),
      state: todoState({ status: e.status, dueOn: e.dueOn, kind: e.kind, priority: e.priority }, today),
    })),
    // Plan unique 33 : ce que le dépôt attend (lu par le connecteur GitHub). SYLAS ne fusionne rien : la
    // ligne ouvre la pull request sur GitHub, où Alex décide.
    ...(repo?.openPulls.slice(0, 3).map((p): TodoRow => ({
      key: `gh:${p.url}`,
      title: p.title,
      dueOn: null,
      dueTime: null,
      source: `GitHub · ${repo.repo}`,
      sourceHref: p.url,
      sourceExternal: true,
      href: p.url,
      external: true,
      late: false,
      state: { label: "En revue", tone: "wait" },
    })) ?? []),
    ...(repo?.failures.slice(0, 2).map((f): TodoRow => ({
      key: `gh:${f.url}`,
      title: f.title,
      dueOn: null,
      dueTime: null,
      source: `GitHub Actions · ${repo.repo}`,
      sourceHref: f.url,
      sourceExternal: true,
      href: f.url,
      external: true,
      late: false,
      state: { label: "Échec", tone: "late" },
    })) ?? []),
  ]
    .sort(todoOrder)
    .slice(0, 12);

  const next = upcoming.find((o) => o.contextId === contextId && o.status !== "cancelled");
  const eventHref = (o: (typeof upcoming)[number]) =>
    o.recurring ? `/agenda/evenements/${o.eventId}?occurrence=${o.start.toISOString()}` : `/agenda/evenements/${o.eventId}`;
  // Un club : ses chiffres viennent de n'importe quelle application allumée qui envoie des indicateurs `club.*`.
  const isClub = Boolean(features.funding || features.allowances);
  const match = isClub ? upcoming.find((o) => o.contextId === contextId && o.status !== "cancelled" && isMatch(o.title)) : undefined;

  const kpis: KpiView[] = myApps.flatMap((a) =>
    a.metrics.map((m) => {
      const points = history.get(`${a.connectorId}:${m.key}`) ?? [];
      const ranges = Object.fromEntries(
        (Object.keys(HISTORY_RANGES) as HistoryRange[]).map((r) => {
          const from = addDays(today, -HISTORY_RANGES[r]);
          return [
            r,
            {
              delta: comparableChange(points, today, r)?.delta ?? null,
              percent: comparableChange(points, today, r)?.percent ?? null,
              points: sparkline(points.filter((p) => p.day >= from).map((p) => p.value)),
            },
          ];
        }),
      ) as KpiView["ranges"];
      return {
        key: `${a.connectorId}:${m.key}`,
        label: m.label,
        value: m.value,
        unit: m.unit,
        app: a.label,
        since: points[0]?.day ?? null,
        ranges,
      };
    }),
  );

  // Quatre indicateurs : ceux des applications d'abord ; ce qui manque, SYLAS le compte (tâches, retards,
  // mails à traiter, documents). Jamais de chiffre inventé : un compte de zéro est un vrai zéro.
  const counts = pilotage.get(contextId)?.counts ?? { mails: 0, documents: 0, contacts: 0 };
  const lateCount = todo.filter((t) => t.late).length;
  const own: Indicator[] = [
    {
      kind: "count",
      key: "tasks",
      label: "Tâches ouvertes",
      value: tasks.length + waitingTasks.length,
      note: waitingTasks.length ? `dont ${waitingTasks.length} en attente` : "dans SYLAS",
      href: tasksOn ? "/taches?vue=contextes" : null,
    },
    { kind: "count", key: "late", label: "En retard", value: lateCount, note: lateCount ? "à reprendre" : "rien en retard", href: null },
    {
      kind: "count",
      key: "mails",
      label: "Mails à traiter",
      value: counts.mails,
      note: "rangés dans ce projet",
      href: `/mails?vue=tout&casquette=${encodeURIComponent(contextId)}`,
    },
    {
      kind: "count",
      key: "documents",
      label: "Documents",
      value: counts.documents,
      note: "rangés dans ce projet",
      href: `/documents?contexte=${encodeURIComponent(contextId)}`,
    },
  ];
  const indicators: Indicator[] = [...kpis.map((kpi): Indicator => ({ kind: "app", kpi })), ...own].slice(0, 4);
  const enabled = new Set(modules.filter((m) => m.enabled).map((m) => m.id));

  let allowanceBlock: ProjectWindowData["allowances"] = null;
  if (features.allowances || allowances.length) {
    const [caps, totals] = await Promise.all([listAllowanceCaps(pool), allowanceTotals(pool)]);
    const thisYear = caps.filter((c) => c.year === year);
    allowanceBlock = {
      // Le volontariat ordinaire n'apparaît que s'il sert : Alex est défrayé comme coach.
      progress: [...thisYear]
        .sort((a, b) => ALLOWANCE_KINDS.indexOf(a.kind) - ALLOWANCE_KINDS.indexOf(b.kind))
        .filter((c) => c.kind !== "volunteer" || allowances.some((a) => a.kind === "volunteer"))
        .map((c) =>
          allowanceProgress(
            c,
            allowances.filter((a) => a.kind === c.kind).map((a) => ({ day: a.day, amountEur: a.amountEur })),
            today,
          ),
        ),
      missingCaps: ALLOWANCE_KINDS.filter((k) => k !== "volunteer" && !thisYear.some((c) => c.kind === k)),
      caps,
      years: totals.filter((t) => t.year >= year - 2).map((t) => ({ kind: t.kind, year: t.year, totalEur: t.totalEur })),
      recent: allowances.slice(0, 8).map((a) => ({ id: a.id, kind: a.kind, day: a.day, amountEur: a.amountEur, note: a.note })),
    };
  }

  const seen = pilotage.get(contextId)?.sinceVisit ?? null;
  const payoutBlock: ProjectWindowData["payouts"] = features.payouts || payouts.payouts.length ? buildPayouts(payouts, today) : null;

  return {
    context: { id: context.id, label: context.label, color: context.color },
    settings,
    activity:
      features.activity && revenue
        ? buildActivity({
            today,
            appUrl: myApps.find((a) => a.appUrl)?.appUrl ?? null,
            apps: myApps,
            kpis,
            revenue,
            requests,
            repoName: settings.githubRepo,
            repo,
            now,
          })
        : null,
    today,
    range,
    focus,
    todo,
    nextEvent: next
      ? {
          title: next.title,
          start: next.start.toISOString(),
          href: next.recurring
            ? `/agenda/evenements/${next.eventId}?occurrence=${next.start.toISOString()}`
            : `/agenda/evenements/${next.eventId}`,
        }
      : null,
    appsConnected: myApps.length,
    kpis,
    indicators,
    profile: projectProfileLabel(contextId),
    club: isClub
      ? {
          season: seasonOf(today).label,
          figures: clubFigures(apps, contextId),
          nextMatch: match ? { title: match.title, start: match.start.toISOString(), href: eventHref(match) } : null,
        }
      : null,
    links: profileLinks(contextId, myApps, enabled),
    allowances: allowanceBlock,
    funding: features.funding || funding.funding.length ? funding : null,
    contacts:
      crmOn && (features.funding || funding.funding.length)
        ? (await listPeople(pool, {})).slice(0, 500).map((p) => ({ id: p.id, name: p.displayName }))
        : [],
    payouts: payoutBlock,
    notes: notes
      ? notes
          .slice(0, 6)
          .map((n) => ({ id: n.id, title: n.title, excerpt: n.excerpt, pinned: n.pinned, updatedAt: n.updatedAt.toISOString() }))
      : null,
    notesTotal: notes?.length ?? 0,
    sinceVisit: seen
      ? {
          seenAt: seen.seenAt.toISOString(),
          mails: seen.mails,
          newTasks: seen.newTasks,
          doneTasks: seen.doneTasks,
          metrics: myApps
            .flatMap((a) => a.metrics.map((m) => ({ ...m, points: history.get(`${a.connectorId}:${m.key}`) ?? [] })))
            .slice(0, 3)
            .flatMap((m) => {
              const delta = changeSince(m.points, localDate(seen.seenAt));
              return delta ? [{ label: m.label, delta, unit: m.unit }] : [];
            }),
        }
      : null,
    tech: techHealth(
      {
        hub: myApps.map((a) => ({ label: a.label, status: a.status, lastSuccessAt: a.lastSuccessAt })),
        repo: settings.githubRepo
          ? {
              name: settings.githubRepo,
              read: repo !== null,
              failures: repo?.failures.length ?? 0,
              lastRelease: repo?.lastRelease ?? null,
              lastCommit: repo?.lastCommit ?? null,
            }
          : null,
      },
      now,
      (date) => formatAgo(date, now),
    ),
    roadmap: roadmapNote && roadmapBody ? { noteId: roadmapNote.id, items: parseRoadmap(roadmapBody.body) } : null,
    payoutMonths: payoutBlock
      ? monthlyTotals(
          payoutBlock.years.flatMap((y) => y.lines),
          today,
        )
      : null,
    mails: mailList
      ? mailList.rows.map((m) => ({
          mailId: m.mailId,
          subject: m.subject,
          from: m.from?.name || m.from?.address || "Expéditeur inconnu",
          receivedAt: m.receivedAt.toISOString(),
          unread: m.unread > 0,
        }))
      : null,
    mailsTotal: mailList?.total ?? 0,
    threads,
    documents: documentList
      ? documentList.documents.slice(0, 8).map((d) => ({ id: d.id, title: d.title, category: d.category, day: d.documentDate }))
      : null,
    documentsTotal: documentList?.total ?? 0,
  };
}
