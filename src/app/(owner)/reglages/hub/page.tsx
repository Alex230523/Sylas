import { Panel } from "@/components/hud";
import { formatAgo } from "@/components/format";
import { ConnectorActions } from "@/components/connectors/connector-actions";
import { ConnectAppForm, GithubForm } from "@/components/settings/hub-settings";
import { listContexts } from "@/lib/contexts/contexts";
import { projectContexts } from "@/lib/contexts/projects";
import { getConnector } from "@/connectors/store";
import { GITHUB_CONNECTOR_ID } from "@/connectors/hub-accounts";
import { listHubApps } from "@/domains/hub/hub";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";
import { SettingsStage } from "@/components/settings/stages";

export const metadata = { title: "Applications des projets" };

/**
 * Réglages › Méga hub (ADR 0021) : applications branchées par le contrat
 * SYLAS (Parasport Manager, Prêt, Volte, toute future app) et GitHub.
 */
export default async function HubSettingsPage() {
  await requireOwnerPage();
  const pool = getPool();
  const [apps, contexts, github] = await Promise.all([listHubApps(pool), listContexts(pool), getConnector(pool, GITHUB_CONNECTOR_ID)]);
  const repos = (github?.config as { repos?: string[] } | undefined)?.repos ?? [];
  return (
    <div className="stack">
      <div>
        <h1 className="page-title">Applications</h1>
        <p className="page-intro">
          Une application rejoint le hub en implémentant le contrat SYLAS (packages/contrat-sylas/README.md) : SYLAS lit ses tâches, ses
          demandes et ses indicateurs toutes les 5 minutes, et ne ferme une tâche qu&apos;après ton clic. Pas à pas :
          docs/runbooks/brancher-une-app.md.
        </p>
      </div>
      <SettingsStage stage="etat">
        <section className="panel s12" aria-labelledby="apps">
          <h2 id="apps" className="lbl">
            <span>Applications branchées</span>
            <span>{apps.length}</span>
          </h2>
          {apps.length === 0 ? (
            <p className="empty">Aucune application pour l&apos;instant.</p>
          ) : (
            <ul className="list" style={{ gap: 12 }}>
              {apps.map((app) => (
                <li key={app.connectorId} className="row" style={{ alignItems: "center", flexWrap: "wrap" }}>
                  <span>
                    <strong>{app.label}</strong>{" "}
                    <span className="mono tiny muted">
                      {app.appId} · {app.capabilities.join(", ") || "aucune capacité"} · lue {formatAgo(app.lastSuccessAt)}
                    </span>
                    {app.lastError && <span className="tiny warn"> — {app.lastError}</span>}
                  </span>
                  <ConnectorActions id={app.connectorId} enabled={app.enabled} />
                </li>
              ))}
            </ul>
          )}
        </section>
      </SettingsStage>
      <SettingsStage stage="branchements">
        <Panel id="brancher-app" title="Brancher une application" span={12}>
          <ConnectAppForm contexts={projectContexts(contexts.filter((c) => !c.archived_at)).map((c) => ({ id: c.id, label: c.label }))} />
        </Panel>
        <Panel
          id="github"
          title="GitHub (lecture seule)"
          span={12}
          aside={github ? <span>lu {formatAgo(github.last_success_at)}</span> : undefined}
        >
          <GithubForm repos={repos} />
          <p className="tiny muted">
            Jeton « fine-grained » limité aux dépôts choisis, permissions en lecture seule : Contents, Pull requests, Issues, Actions.
          </p>
        </Panel>
      </SettingsStage>
    </div>
  );
}
