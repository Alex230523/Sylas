import Link from "next/link";
import { ContextChip, Empty, Orb, Panel, StatusDot, type Status } from "@/components/hud";
import { MarkAllRead } from "@/components/notifications/mark-all-read";
import { formatAgo, formatTime, greeting } from "@/components/format";
import { healthThresholds } from "@/lib/env";
import { listContexts } from "@/lib/contexts/contexts";
import { countItemsByContext } from "@/lib/items/items";
import { listEvents } from "@/lib/events/events";
import { EVENT_LABELS, isEventType } from "@/lib/events/catalog";
import { listNotifications } from "@/lib/notifications/notifications";
import { listModules } from "@/lib/modules/settings";
import { CHECK_LABELS, checkWorker, listChecks, type CheckName } from "@/lib/system/health";
import { CONNECTOR_CATALOG } from "@/connectors/registry";
import { listConnectors } from "@/connectors/store";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Cockpit" };

/**
 * Cockpit v0 (socle, lot 0) : uniquement des données réelles du socle —
 * santé du système, notifications, journal, contextes, sécurité, feuille de
 * route. Les widgets agenda, tâches, mails, sport… arrivent avec leurs lots.
 */
export default async function CockpitPage() {
  const session = await requireOwnerPage();
  const pool = getPool();
  const thresholds = healthThresholds();
  const [checks, worker, notifications, events, contexts, counts, modules, connectors] = await Promise.all([
    listChecks(pool),
    checkWorker(pool, thresholds.workerMaxSilenceSeconds),
    listNotifications(pool, { unreadOnly: true, limit: 5 }),
    listEvents(pool, { limit: 8 }),
    listContexts(pool),
    countItemsByContext(pool),
    listModules(pool),
    listConnectors(pool),
  ]);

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
    notifications.length > 0
      ? `${notifications.length} notification${notifications.length > 1 ? "s" : ""} non lue${notifications.length > 1 ? "s" : ""}.`
      : "",
    `Le socle est en recette ; le lot ${nextLot ?? 1} ajoutera la suite.`,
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
          <Link className="btn" href="/journal">
            Journal
          </Link>
          <Link className="btn" href="/connecteurs">
            Connecteurs
          </Link>
          <Link className="btn" href="/reglages/modules">
            Feuille de route
          </Link>
        </div>
      </Panel>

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

      <Panel id="journal" title="Journal" aside="Événements" span={5}>
        {events.length === 0 ? (
          <Empty>Le journal est vide. Chaque élément créé, lien ajouté ou synchronisation y laissera une ligne.</Empty>
        ) : (
          <ol className="log">
            {events.map((e) => (
              <li key={e.id}>
                <span className="muted">{formatTime(e.occurred_at)}</span>
                <span className="acc">{(isEventType(e.type) ? EVENT_LABELS[e.type] : e.type).toUpperCase()}</span>
                <span>{e.item_title ?? describePayload(e.payload)}</span>
              </li>
            ))}
          </ol>
        )}
        <Link className="lnk" href="/journal">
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
              label={session.security.twoFactorEnabled ? "ACTIF" : "INACTIF"}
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
                .filter((m) => m.lot <= (nextLot ?? 1) + 1)
                .map((m) => (
                  <tr key={m.id}>
                    <td className="mono">{m.lot}</td>
                    <td>{m.label}</td>
                    <td>
                      <StatusDot
                        status={m.status === "à venir" ? "unknown" : m.status === "en recette" ? "warning" : "ok"}
                        label={m.status.toUpperCase()}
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
            Aucun connecteur branché pour l&apos;instant. {CONNECTOR_CATALOG.length} sont prévus ; le premier (Apple Calendar) arrive au lot
            1.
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
