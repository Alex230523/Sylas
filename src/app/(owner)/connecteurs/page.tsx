import { ConnectorActions } from "@/components/connectors/connector-actions";
import { MissedList } from "@/components/connectors/missed";
import { missedFrom } from "@/connectors/missed";
import { relayOverview } from "@/domains/messages/relay";
import { formatAgo, formatDateTime } from "@/components/format";
import { StatusDot, type Status } from "@/components/hud";
import { CONNECTOR_CATALOG, findDefinition } from "@/connectors/registry";
import { listConnectors, type ConnectorRow } from "@/connectors/store";
import { listReceipts } from "@/domains/sport/apple-health";
import { listCaptureTokens } from "@/domains/tasks/capture";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Connecteurs" };

const STATUS: Record<ConnectorRow["status"], { status: Status; label: string }> = {
  never: { status: "unknown", label: "Jamais synchronisé" },
  ok: { status: "ok", label: "OK" },
  error: { status: "critical", label: "En échec" },
  needs_auth: { status: "warning", label: "À réautoriser" },
};

/**
 * Centre des connecteurs (ADR 0006) : état de chaque source branchée
 * (dernière synchronisation, erreur, fin de consentement), les sources qui
 * ENVOIENT à SYLAS avec un jeton (Apple Santé, lot 5) et la liste de ceux
 * qui arrivent avec les prochains lots.
 */
export default async function ConnectorsPage() {
  await requireOwnerPage();
  const pool = getPool();
  const [connectors, receipts, tokens, relay] = await Promise.all([
    listConnectors(pool),
    listReceipts(pool, 1),
    listCaptureTokens(pool),
    relayOverview(pool),
  ]);
  const missed = missedFrom({ connectors, relay, lastReceipt: receipts[0]?.receivedAt ?? null });
  const configuredKinds = new Set(connectors.map((c) => c.kind));
  const inbound = CONNECTOR_CATALOG.filter((c) => c.inboundScope);
  const planned = CONNECTOR_CATALOG.filter((c) => !configuredKinds.has(c.kind) && !c.inboundScope);

  return (
    <div className="stack">
      <div>
        <h1 className="page-title">Centre des connecteurs</h1>
        <p className="page-intro">
          Le NAS va chercher les données ; seuls Apple Santé et les Raccourcis iOS envoient eux-mêmes, avec un jeton qui ne permet que
          d&apos;ajouter. Les accès sont chiffrés en base, en lecture seule dès que possible. Après trois échecs d&apos;affilée, la santé du
          système envoie une alerte.
        </p>
      </div>

      {missed.length > 0 && (
        <section className="panel" id="pas-passe" aria-labelledby="t-missed">
          <h2 id="t-missed" className="lbl">
            <span>Ce qui n&apos;est pas passé</span>
            <b>{missed.length}</b>
          </h2>
          <p className="tiny soft">
            Chaque relance reprend depuis la dernière donnée bien reçue : rien n&apos;est doublé, rien n&apos;est sauté.
          </p>
          <MissedList lines={missed.map(({ since, family: _family, ...m }) => ({ ...m, since: since ? formatAgo(since) : null }))} />
        </section>
      )}

      <section className="panel" aria-labelledby="t-configured">
        <h2 id="t-configured" className="lbl">
          <span>Branchés</span>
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
                        <StatusDot status="unknown" label="Coupé" />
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

      <section className="panel" aria-labelledby="t-inbound">
        <h2 id="t-inbound" className="lbl">
          <span>Envoient à SYLAS</span>
          <b>{inbound.length}</b>
        </h2>
        <div className="table-wrap" tabIndex={0} role="group" aria-label="Tableau : Sources qui envoient à SYLAS avec un jeton">
          <table className="table">
            <caption className="sr">Sources qui envoient à SYLAS avec un jeton</caption>
            <thead>
              <tr>
                <th scope="col">Source</th>
                <th scope="col">Dernier envoi</th>
                <th scope="col">Jetons actifs</th>
                <th scope="col">À savoir</th>
              </tr>
            </thead>
            <tbody>
              {inbound.map((c) => {
                const active = tokens.filter((t) => t.scope === c.inboundScope && !t.revokedAt).length;
                const last = c.kind === "health-auto-export" ? (receipts[0]?.receivedAt ?? null) : null;
                return (
                  <tr key={c.kind}>
                    <td>
                      {c.label}
                      <div className="mono tiny muted">lot {c.lot}</div>
                    </td>
                    <td>
                      {last ? (
                        <StatusDot status="ok" label={formatAgo(last)} />
                      ) : (
                        <StatusDot status="unknown" label={active ? "Rien reçu" : "Pas de jeton"} />
                      )}
                    </td>
                    <td className="mono tiny">{active}</td>
                    <td className="tiny muted">{c.caveat ?? "—"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <section className="panel" aria-labelledby="t-planned">
        <h2 id="t-planned" className="lbl">
          <span>Prévus par le plan directeur</span>
          <b>{planned.length}</b>
        </h2>
        <div className="table-wrap" tabIndex={0} role="group" aria-label="Tableau : Connecteurs prévus">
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
