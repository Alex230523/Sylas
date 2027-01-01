import path from "node:path";
import Link from "@/components/link";
import { ContextChip, Empty, Panel, StatusDot, type Status, LinkButton } from "@/components/hud";
import { formatAgo, formatDateTime, formatTime } from "@/components/format";
import { listContexts } from "@/lib/contexts/contexts";
import { countItemsByContext } from "@/lib/items/items";
import { listEvents } from "@/lib/events/events";
import { EVENT_LABELS, isEventType } from "@/lib/events/catalog";
import { buildVersion, healthThresholds } from "@/lib/env";
import { listModules } from "@/lib/modules/settings";
import { CHECK_LABELS, checkWorker, listChecks, type CheckName } from "@/lib/system/health";
import { compareDeployment, listMigrationNames, readDeploymentState, type Verdict } from "@/lib/system/version";
import { BrowserCheck } from "@/components/system/browser-check";
import { CONNECTOR_CATALOG } from "@/connectors/registry";
import { listConnectors } from "@/connectors/store";
import { getPool } from "@/server/runtime";
import { slowJournal } from "@/server/slow-requests";
import { KIND_LABELS, likelyCause } from "@/lib/diagnostics/slow-requests";
import { SettingsAdvanced, SettingsStage } from "@/components/settings/stages";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Système" };

const SECONDS = new Intl.NumberFormat("fr-BE", { minimumFractionDigits: 1, maximumFractionDigits: 1 });

/**
 * L'état de SYLAS lui-même (lot 14B) : santé des services, journal
 * d'événements, contextes, sécurité de la session, feuille de route et
 * connecteurs. Ces panneaux occupaient le cockpit ; ils servent quand on
 * vérifie la machine, pas pour commencer la journée. Le pied du menu y mène.
 */
export default async function SystemPage() {
  const session = await requireOwnerPage();
  const pool = getPool();
  const thresholds = healthThresholds();
  const [checks, worker, events, contexts, counts, modules, connectors, deployment] = await Promise.all([
    listChecks(pool),
    checkWorker(pool, thresholds.workerMaxSilenceSeconds),
    listEvents(pool, { limit: 12 }),
    listContexts(pool),
    countItemsByContext(pool),
    listModules(pool),
    listConnectors(pool),
    // Le dossier voyage avec le serveur autonome (next.config.ts) ; absent, la comparaison dit « inconnu ».
    listMigrationNames(path.join(process.cwd(), "db", "migrations")).then((expectedMigrations) =>
      readDeploymentState(pool, {
        web: buildVersion(),
        expectedMigrations,
        maxSilenceSeconds: thresholds.workerMaxSilenceSeconds,
      }),
    ),
  ]);
  // Journal des pages lentes : une copie, pour que le rendu de cette page ne s'y voie pas à moitié.
  const journal = slowJournal();
  const slow = { ...journal, entries: [...journal.entries] };
  const versionRows = compareDeployment(deployment);
  const gaps = versionRows.filter((r) => r.verdict === "ecart").length;
  const systemRows: { name: CheckName; status: Status; message: string }[] = [
    ...checks.map((c) => ({ name: c.name, status: c.status as Status, message: c.message })),
    { name: worker.name, status: worker.status, message: worker.message },
  ];
  const totalItems = [...counts.values()].reduce((a, b) => a + b, 0);
  const nextLot = modules.filter((m) => m.status === "à venir").sort((a, b) => a.lot - b.lot)[0]?.lot;
  const activeConnectors = connectors.filter((c) => c.enabled).length;

  return (
    <div className="stack">
      <h1 className="page-title">Système</h1>
      <SettingsStage stage="etat">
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
        <Panel id="version" title="Version servie" aside={<b>{gaps ? `${gaps} écart${gaps > 1 ? "s" : ""}` : "aucun écart"}</b>} span={8}>
          {/* Sur téléphone le tableau défile : il doit se rejoindre au clavier. */}
          <div className="table-wrap" tabIndex={0} role="region" aria-label="Tableau des versions">
            <table className="table">
              <caption className="sr">Version attendue et observée de chaque partie de SYLAS</caption>
              <thead>
                <tr>
                  <th scope="col">Partie</th>
                  <th scope="col">Attendu</th>
                  <th scope="col">Observé</th>
                  <th scope="col">Verdict</th>
                </tr>
              </thead>
              <tbody>
                {versionRows.map((r) => (
                  <tr key={r.id} data-verdict={r.verdict}>
                    <td>{r.label}</td>
                    <td className="mono tiny">{r.expected}</td>
                    <td className="mono tiny">{r.observed}</td>
                    <td style={{ whiteSpace: "nowrap" }}>
                      <StatusDot status={VERDICT_STATUS[r.verdict]} label={VERDICT_LABELS[r.verdict]} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="muted tiny">
            Le main de GitHub et l&apos;image réellement lancée se lisent sur la machine : deploy/diagnostic-version.sh (lecture seule).
          </p>
        </Panel>
        <Panel id="navigateur" title="Ce navigateur" aside="Safari, privé, application" span={4}>
          <BrowserCheck />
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
                    status={
                      c.status === "ok" ? "ok" : c.status === "never" ? "unknown" : c.status === "needs_auth" ? "warning" : "critical"
                    }
                    label={formatAgo(c.last_success_at)}
                  />
                </li>
              ))}
            </ul>
          )}
          <LinkButton href="/connecteurs">Centre des connecteurs</LinkButton>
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
          <LinkButton href="/reglages/securite">Passkeys et sessions</LinkButton>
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
          <LinkButton href="/reglages/contextes">Gérer les contextes</LinkButton>
        </Panel>
      </SettingsStage>
      <SettingsAdvanced open={slow.slow > 0} summary={`Pages lentes (${slow.slow}), journal d'événements, feuille de route`}>
        <Panel id="lenteurs" title="Pages lentes" aside={<b>{slow.slow ? `${slow.slow} depuis le démarrage` : "aucune"}</b>} span={12}>
          <p className="muted tiny">
            {slow.served} réponse{slow.served > 1 ? "s" : ""} mesurée{slow.served > 1 ? "s" : ""} depuis le démarrage du serveur (
            {formatDateTime(new Date(slow.startedAt))}), dont {slow.slow} de plus d&apos;une seconde. Gardé en mémoire seulement : le
            journal repart de zéro à chaque redémarrage. Aucun contenu : une adresse sans ses paramètres ni ses identifiants, des durées et
            des comptes.
          </p>
          {slow.entries.length === 0 ? (
            <Empty>
              Aucune réponse de plus d&apos;une seconde. Si SYLAS rame quand même, le temps se perd dans le navigateur ou sur le réseau.
            </Empty>
          ) : (
            <div className="table-wrap" tabIndex={0} role="region" aria-label="Tableau des pages lentes">
              <table className="table">
                <caption className="sr">Réponses du serveur de plus d&apos;une seconde, les plus récentes d&apos;abord</caption>
                <thead>
                  <tr>
                    <th scope="col">Quand</th>
                    <th scope="col">Adresse</th>
                    <th scope="col">Type</th>
                    <th scope="col" className="num">
                      Durée
                    </th>
                    <th scope="col" className="num">
                      Base
                    </th>
                    <th scope="col" className="num">
                      Attente d&apos;une connexion
                    </th>
                    <th scope="col" className="num">
                      Serveur bloqué
                    </th>
                    <th scope="col" className="num">
                      En même temps
                    </th>
                    <th scope="col">Piste</th>
                  </tr>
                </thead>
                <tbody>
                  {slow.entries.slice(0, 40).map((e, i) => (
                    <tr key={`${e.at}-${i}`}>
                      <td className="tiny" style={{ whiteSpace: "nowrap" }}>
                        {formatDateTime(new Date(e.at))}
                      </td>
                      <td className="mono tiny">
                        {e.method === "GET" ? "" : `${e.method} `}
                        {e.path}
                        {e.status >= 400 ? ` (${e.status})` : ""}
                      </td>
                      <td className="tiny">{KIND_LABELS[e.kind]}</td>
                      <td className="num mono tiny">{SECONDS.format(e.ms / 1000)} s</td>
                      <td className="num mono tiny">
                        {e.queries} req. · {SECONDS.format(e.dbMs / 1000)} s
                      </td>
                      <td className="num mono tiny">{e.poolWaitMs >= 50 ? `${SECONDS.format(e.poolWaitMs / 1000)} s` : "—"}</td>
                      <td className="num mono tiny">{e.stallMs >= 50 ? `${SECONDS.format(e.stallMs / 1000)} s` : "—"}</td>
                      <td className="num mono tiny">{e.concurrent}</td>
                      <td className="tiny">{likelyCause(e)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="muted tiny">
            « Base » : requêtes SQL de cette réponse et leur durée cumulée (elles tournent souvent ensemble : le cumul peut dépasser la
            durée). « Serveur bloqué » : le plus long moment où le serveur n&apos;a rien pu traiter d&apos;autre pendant cette réponse.
          </p>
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
          <LinkButton href="/reglages/journaux">Tout le journal</LinkButton>
        </Panel>
        <Panel id="feuille-de-route" title="Feuille de route" aside={`${modules.length} modules`} span={8}>
          <div className="table-wrap" tabIndex={0} role="group" aria-label="Tableau : Modules de SYLAS par lot">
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
          <LinkButton href="/reglages/modules">Les 20 modules</LinkButton>
        </Panel>
      </SettingsAdvanced>
    </div>
  );
}

const VERDICT_STATUS: Record<Verdict, Status> = { ok: "ok", ecart: "critical", inconnu: "unknown" };
const VERDICT_LABELS: Record<Verdict, string> = { ok: "Conforme", ecart: "Écart", inconnu: "Inconnu" };

const LEVEL_LABELS: Record<string, string> = { info: "Information", success: "Rétabli", warning: "À surveiller", critical: "Critique" };

function describePayload(payload: Record<string, unknown>): string {
  if (typeof payload.message === "string") return payload.message;
  if (typeof payload.level === "string") return LEVEL_LABELS[payload.level] ?? payload.level;
  if (typeof payload.connectorId === "string") return payload.connectorId;
  if (typeof payload.moduleId === "string") return payload.moduleId;
  return "—";
}
