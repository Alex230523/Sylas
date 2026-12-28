import Link from "@/components/link";
import { CloseInApp, RequestStatus } from "@/components/hub/hub-actions";
import { ListenButton } from "@/components/assistant/chat";
import { Empty, StatusDot, type Status } from "@/components/hud";
import { formatAgo, formatDue } from "@/components/format";
import { localDate } from "@/lib/time";
import { latestBriefing } from "@/domains/assistant/briefings";
import { HUB_VIEWS, hubCounts, listGithubActivity, listHubApps, listHubEntries, type HubView } from "@/domains/hub/hub";
import { PRIORITY_LABELS } from "@/domains/hub/requests";
import { ProjectsPanel } from "@/components/today/projects";
import {
  arrangeProjects,
  PROJECT_FILTERS,
  PROJECT_ORDERS,
  type ProjectFilter,
  type ProjectOrder,
} from "@/domains/business/project-arrange";
import { loadProjectCards } from "@/server/project-cards";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";
import { ScrollTabs } from "@/components/scroll-tabs";

export const metadata = { title: "Projets" };

const VIEW_LABELS: Record<HubView, string> = { tout: "Tout", taches: "Tâches", demandes: "Demandes" };
const CONNECTOR_STATUS: Record<string, Status> = { ok: "ok", error: "critical", needs_auth: "warning", never: "unknown" };
const GITHUB_KIND: Record<string, string> = {
  commit: "Commit",
  pull_request: "Pull request",
  issue: "Issue",
  release: "Version",
  workflow_failure: "CI en échec",
};
const TREND: Record<string, string> = { up: "↑", down: "↓", flat: "→" };

/**
 * Projets (l'ancien « Méga hub », renommé le 17 décembre) : en tête, les
 * cartes des projets, les mêmes que l'aperçu d'Aujourd'hui ; dessous, le méga
 * hub (ADR 0021) : les tâches et demandes de toutes les applications
 * d'Alex (Parasport Manager, Prêt, Volte…) dans une seule liste, par
 * urgence ; leurs indicateurs ; l'activité GitHub ; le point du lundi.
 * SYLAS n'agit dans une application qu'après ton clic.
 */
export default async function HubPage({
  searchParams,
}: {
  searchParams: Promise<{ vue?: string; tri?: string; app?: string; projets?: string; ordre?: string }>;
}) {
  await requireOwnerPage();
  const params = await searchParams;
  const view: HubView = (HUB_VIEWS as readonly string[]).includes(params.vue ?? "") ? (params.vue as HubView) : "tout";
  const sort = params.tri === "app" ? "app" : "urgence";
  // Plan unique 28 : statut et tri des projets dans l'adresse ; ouvrir un projet (fenêtre) puis le fermer les garde.
  const filter: ProjectFilter = (PROJECT_FILTERS as readonly string[]).includes(params.projets ?? "")
    ? (params.projets as ProjectFilter)
    : "actifs";
  const order: ProjectOrder = (PROJECT_ORDERS as readonly string[]).includes(params.ordre ?? "")
    ? (params.ordre as ProjectOrder)
    : "echeance";
  const pool = getPool();
  const today = localDate();
  const [projects, apps, entries, counts, github, weekly] = await Promise.all([
    loadProjectCards(pool, today, new Date()),
    listHubApps(pool),
    listHubEntries(pool, { view, sort, app: params.app, limit: 200 }, today),
    hubCounts(pool, today),
    listGithubActivity(pool, { limit: 15 }),
    latestBriefing(pool, "hub_weekly"),
  ]);
  const link = (patch: Record<string, string | undefined>) => {
    const next = new URLSearchParams();
    const merged = {
      vue: view === "tout" ? undefined : view,
      tri: sort === "app" ? "app" : undefined,
      app: params.app,
      projets: filter === "actifs" ? undefined : filter,
      ordre: order === "echeance" ? undefined : order,
      ...patch,
    };
    for (const [k, v] of Object.entries(merged)) if (v) next.set(k, v);
    const qs = next.toString();
    return qs ? `/hub?${qs}` : "/hub";
  };

  return (
    <div className="stack">
      <div className="row" style={{ alignItems: "flex-end", flexWrap: "wrap" }}>
        <div>
          <h1 className="page-title">Projets</h1>
          <p className="page-intro">
            Tes projets, puis leurs applications : {counts.openTasks} tâche(s) ouverte(s) dont {counts.urgentTasks} urgente(s) et{" "}
            {counts.overdueTasks} en retard ; {counts.newRequests} nouvelle(s) demande(s).
          </p>
        </div>
        <Link className="lnk" href="/reglages/hub">
          Brancher une application →
        </Link>
      </div>

      <ProjectsPanel
        projects={arrangeProjects(projects, filter, order)}
        full
        controls={{
          filter,
          order,
          total: projects.length,
          href: (patch) => {
            const nextFilter = patch.projets ?? filter;
            const nextOrder = patch.ordre ?? order;
            return link({
              projets: nextFilter === "actifs" ? undefined : nextFilter,
              ordre: nextOrder === "echeance" ? undefined : nextOrder,
            });
          },
        }}
      />

      {apps.length === 0 && (
        <section className="panel">
          <Empty>
            Aucune application branchée. Une application rejoint le hub en implémentant le contrat SYLAS (packages/contrat-sylas), puis{" "}
            <Link href="/reglages/hub">avec son adresse et sa clé</Link>.
          </Empty>
        </section>
      )}

      <div className="g">
        {apps.map((app) => (
          <section key={app.connectorId} className="panel s4" aria-labelledby={`app-${app.appId}`}>
            <h2 id={`app-${app.appId}`} className="lbl">
              <span>{app.label}</span>
              <StatusDot
                status={CONNECTOR_STATUS[app.status] ?? "unknown"}
                label={app.lastSuccessAt ? formatAgo(app.lastSuccessAt) : "jamais lu"}
              />
            </h2>
            <p className="tiny soft">
              {app.openTasks} tâche(s) · {app.openRequests} demande(s)
              {app.appUrl && (
                <>
                  {" · "}
                  <a href={app.appUrl} target="_blank" rel="noopener noreferrer">
                    Ouvrir l&apos;app
                  </a>
                </>
              )}
            </p>
            {app.lastError && <p className="tiny warn">{app.lastError}</p>}
            {app.metrics.length > 0 && (
              <dl className="metrics">
                {app.metrics.map((m) => (
                  <div key={m.key}>
                    <dt className="mono tiny muted">{m.label}</dt>
                    <dd className="mono">
                      {new Intl.NumberFormat("fr-BE").format(m.value)}
                      {m.unit ? ` ${m.unit}` : ""}{" "}
                      {m.trend && (
                        <span role="img" aria-label={m.trend === "up" ? "en hausse" : m.trend === "down" ? "en baisse" : "stable"}>
                          {TREND[m.trend]}
                        </span>
                      )}
                    </dd>
                  </div>
                ))}
              </dl>
            )}
          </section>
        ))}
      </div>

      <ScrollTabs label="Vues du méga hub">
        {HUB_VIEWS.map((id) => (
          <Link key={id} href={link({ vue: id === "tout" ? undefined : id })} aria-current={id === view ? "page" : undefined}>
            {VIEW_LABELS[id]}
          </Link>
        ))}
        <Link href={link({ tri: sort === "app" ? undefined : "app" })}>
          {sort === "app" ? "Trier par urgence" : "Grouper par application"}
        </Link>
      </ScrollTabs>

      <section className="panel" aria-labelledby="liste-hub">
        <h2 id="liste-hub" className="lbl">
          <span>{VIEW_LABELS[view]}</span>
          <span>{entries.length}</span>
        </h2>
        {entries.length === 0 ? (
          <Empty>Rien d&apos;ouvert dans les applications.</Empty>
        ) : (
          <ul className="list hub-list">
            {entries.map((e) => {
              const due = e.dueOn ? formatDue(e.dueOn, null, today) : null;
              return (
                <li key={e.itemId} className="row" style={{ alignItems: "center", flexWrap: "wrap" }}>
                  <div style={{ minWidth: 0, flex: "1 1 320px" }}>
                    <p className="mono tiny muted">
                      {e.appLabel} · {e.kind === "task" ? "Tâche" : e.origin === "mail" ? "Demande (mail)" : "Demande"} · priorité{" "}
                      {PRIORITY_LABELS[e.priority]}
                    </p>
                    {e.url ? (
                      <a href={e.url} target="_blank" rel="noopener noreferrer">
                        {e.title}
                      </a>
                    ) : (
                      <Link href={`/elements/${e.itemId}`}>{e.title}</Link>
                    )}
                    {e.summary && <p className="tiny soft">{e.summary}</p>}
                    <p className="tiny muted">
                      {e.requester && `De ${e.requester} · `}
                      {e.assignee && `Pour ${e.assignee} · `}
                      {e.group && `${e.group} · `}
                      mis à jour {formatAgo(e.updatedAt)}
                    </p>
                  </div>
                  <div className="cluster">
                    {due && (
                      <span className="due mono tiny" data-tone={due.tone}>
                        {due.label}
                      </span>
                    )}
                    {e.kind === "task" && (e.canClose || e.closeRequested) && (
                      <CloseInApp id={e.itemId} title={e.title} app={e.appLabel} pending={e.closeRequested} />
                    )}
                    {e.kind === "request" && e.origin === "mail" && <RequestStatus id={e.itemId} status={e.status} title={e.title} />}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <div className="g">
        <section className="panel s6" aria-labelledby="point-hebdo" id="point-hebdo">
          <h2 id="point-hebdo" className="lbl">
            <span>Point hebdo</span>
            {weekly && <ListenButton text={weekly.content} />}
          </h2>
          {weekly ? <div className="prose">{weekly.content}</div> : <Empty>Le premier point arrive lundi à 7 h 30.</Empty>}
        </section>
        <section className="panel s6" aria-labelledby="github">
          <h2 id="github" className="lbl">
            <span>GitHub</span>
            <span>{github.length}</span>
          </h2>
          {github.length === 0 ? (
            <Empty>
              GitHub n&apos;est pas branché : <Link href="/reglages/hub">Réglages › Applications</Link>.
            </Empty>
          ) : (
            <ul className="list" style={{ gap: 6 }}>
              {github.map((a) => (
                <li key={`${a.repo}-${a.kind}-${a.url}`}>
                  <span className="mono tiny muted">
                    {GITHUB_KIND[a.kind]} · {a.repo} ·{" "}
                  </span>
                  <a href={a.url} target="_blank" rel="noopener noreferrer">
                    {a.title}
                  </a>
                  <span className="mono tiny muted">
                    {" "}
                    · {a.state ? `${a.state} · ` : ""}
                    {formatAgo(a.occurredAt)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
