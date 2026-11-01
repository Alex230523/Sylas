import { ConnectorActions } from "@/components/connectors/connector-actions";
import { formatAgo, formatDateTime } from "@/components/format";
import { StatusDot, type Status } from "@/components/hud";
import { CONNECTOR_CATALOG, findDefinition } from "@/connectors/registry";
import { listConnectors, type ConnectorRow } from "@/connectors/store";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Connecteurs" };

const STATUS: Record<ConnectorRow["status"], { status: Status; label: string }> = {
  never: { status: "unknown", label: "JAMAIS SYNCHRONISÉ" },
  ok: { status: "ok", label: "OK" },
  error: { status: "critical", label: "EN ÉCHEC" },
  needs_auth: { status: "warning", label: "À RÉAUTORISER" },
};

/**
 * Centre des connecteurs (ADR 0006) : état de chaque source branchée
 * (dernière synchronisation, erreur, fin de consentement) et liste de ceux qui
 * arrivent avec les prochains lots.
 */
export default async function ConnectorsPage() {
  await requireOwnerPage();
  const connectors = await listConnectors(getPool());
  const configuredKinds = new Set(connectors.map((c) => c.kind));
  const planned = CONNECTOR_CATALOG.filter((c) => !configuredKinds.has(c.kind));

  return (
    <div className="stack">
      <div>
        <h1 className="page-title">Centre des connecteurs</h1>
        <p className="page-intro">
          C&apos;est toujours le NAS qui va chercher les données : aucune source n&apos;écrit directement dans SYLAS. Les accès sont
          chiffrés en base, en lecture seule dès que possible. Après trois échecs d&apos;affilée, la santé du système envoie une alerte.
        </p>
      </div>

      <section className="panel" aria-labelledby="t-configured">
        <h2 id="t-configured" className="lbl">
          <span>◢ Branchés</span>
          <b>{connectors.length}</b>
        </h2>
        {connectors.length === 0 ? (
          <p className="empty">
            Aucun connecteur branché. Le socle (lot 0) livre le cadre ; le premier connecteur, Apple Calendar, arrive au lot 1.
          </p>
        ) : (
          <div className="table-wrap">
            <table className="table">
              <caption className="sr">Connecteurs branchés</caption>
              <thead>
                <tr>
                  <th scope="col">Connecteur</th>
                  <th scope="col">État</th>
                  <th scope="col">Dernière réussite</th>
                  <th scope="col">Erreur</th>
                  <th scope="col">Consentement</th>
                  <th scope="col">
                    <span className="sr">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {connectors.map((c) => (
                  <tr key={c.id}>
                    <td>
                      {c.label}
                      <div className="mono tiny muted">
                        {c.kind}
                        {!findDefinition(c.kind) && " · pas encore codé"}
                      </div>
                    </td>
                    <td>
                      {c.enabled ? (
                        <StatusDot status={STATUS[c.status].status} label={STATUS[c.status].label} />
                      ) : (
                        <StatusDot status="unknown" label="COUPÉ" />
                      )}
                    </td>
                    <td className="mono tiny">{formatAgo(c.last_success_at)}</td>
                    <td className="tiny">{c.last_error ? <span className="warn">{c.last_error}</span> : "—"}</td>
                    <td className="mono tiny">{c.consent_expires_at ? formatDateTime(c.consent_expires_at) : "—"}</td>
                    <td>
                      <ConnectorActions id={c.id} enabled={c.enabled} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="panel" aria-labelledby="t-planned">
        <h2 id="t-planned" className="lbl">
          <span>◢ Prévus par le plan directeur</span>
          <b>{planned.length}</b>
        </h2>
        <div className="table-wrap">
          <table className="table">
            <caption className="sr">Connecteurs prévus</caption>
            <thead>
              <tr>
                <th scope="col">Lot</th>
                <th scope="col">Connecteur</th>
                <th scope="col">Apporte</th>
                <th scope="col">À savoir</th>
              </tr>
            </thead>
            <tbody>
              {planned.map((c) => (
                <tr key={c.kind}>
                  <td className="mono">{c.lot}</td>
                  <td>{c.label}</td>
                  <td className="soft">{c.purpose}</td>
                  <td className="tiny muted">{c.caveat ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
