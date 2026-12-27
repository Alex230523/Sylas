import Link from "@/components/link";
import { StatusDot, type Status } from "@/components/hud";
import { formatAgo } from "@/components/format";
import type { RelayOverview, RelayState } from "@/domains/messages/relay";

/**
 * État de la relève du Mac (Beeper), en remplacement du bouton de l'extension Chrome.
 * Rien de ce qui est affiché ne vient d'un message : des heures, des réseaux, des états choisis
 * dans une liste fermée, et les quatre derniers caractères des jetons (déjà montrés dans les réglages).
 */
const OVERALL: Record<RelayOverview["state"], { status: Status; text: string }> = {
  fresh: { status: "ok", text: "Relève du Mac à jour" },
  late: { status: "warning", text: "Relève du Mac en retard" },
  stopped: { status: "critical", text: "Relève du Mac arrêtée" },
  never: { status: "unknown", text: "Relève du Mac jamais vue" },
};

const ACCOUNT: Record<RelayState, { status: Status; text: string }> = {
  ok: { status: "ok", text: "à jour" },
  catching_up: { status: "warning", text: "rattrapage en cours" },
  disconnected: { status: "critical", text: "compte déconnecté dans Beeper" },
  beeper_error: { status: "critical", text: "Beeper injoignable ou jeton refusé" },
  sylas_error: { status: "critical", text: "SYLAS a refusé le dépôt" },
  error: { status: "warning", text: "réponse inattendue, nouvel essai" },
};

export function RelayLine({ relay }: { relay: RelayOverview }) {
  const overall = OVERALL[relay.state];
  const accounts = relay.report?.accounts ?? [];
  const ok = accounts.filter((a) => a.state === "ok").length;
  return (
    <p className="soft">
      <StatusDot status={overall.status} label={overall.text} />
      {relay.lastSeen && <> · dernier passage {formatAgo(relay.lastSeen)}</>}
      {accounts.length > 0 && (
        <>
          {" "}
          · {ok}/{accounts.length} comptes à jour
        </>
      )}{" "}
      ·{" "}
      <Link className="lnk" href="/reglages/messages#releve">
        Détails
      </Link>
    </p>
  );
}

export function RelayDetails({ relay }: { relay: RelayOverview }) {
  const overall = OVERALL[relay.state];
  const received = Object.entries(relay.lastReceived);
  return (
    <div className="stack">
      <p>
        <StatusDot status={overall.status} label={overall.text} />
        {relay.lastSeen ? <> · dernier passage {formatAgo(relay.lastSeen)}</> : <> · aucun passage reçu</>}
      </p>
      {relay.state === "stopped" && (
        <p className="soft">
          Vérifie que le Mac est allumé et réveillé, que ta session est ouverte et que Beeper et Tailscale tournent. La relève reprend seule
          au réveil, avec douze heures de rattrapage par passage.
        </p>
      )}
      {relay.report ? (
        <>
          <ul className="list" aria-label="Comptes relevés">
            {relay.report.accounts.map((a, i) => (
              <li key={i}>
                <StatusDot status={ACCOUNT[a.state].status} label={`${a.platform} · ${ACCOUNT[a.state].text}`} />
                <span className="tiny muted"> · vu {formatAgo(a.checked)}</span>
              </li>
            ))}
          </ul>
          <p className="tiny muted">
            Bilan de l&apos;agent {relay.report.version}, reçu {formatAgo(relay.report.reported_at)}.
          </p>
        </>
      ) : (
        relay.lastSeen && (
          <p className="tiny muted">
            L&apos;agent installé n&apos;envoie pas encore d&apos;état par compte : mets-le à jour pour le voir ici.
          </p>
        )
      )}
      {received.length > 0 && (
        <p className="tiny muted">Dernier message reçu : {received.map(([platform, at]) => `${platform} ${formatAgo(at)}`).join(" · ")}.</p>
      )}
      {relay.activeTokens.length > 1 && (
        <p role="alert">
          {relay.activeTokens.length} jetons Messages sont actifs (fin {relay.activeTokens.map((t) => `…${t.hint}`).join(", ")}). Un seul
          sert à la relève : révoque les autres dans{" "}
          <Link className="lnk" href="/reglages/raccourcis">
            Raccourcis iOS
          </Link>
          .
        </p>
      )}
    </div>
  );
}
