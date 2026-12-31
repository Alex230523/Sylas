import Link from "@/components/link";
import { Empty, Panel } from "@/components/hud";
import { formatDayTime } from "@/components/format";
import { ForgetAdviceButton } from "@/components/sport/week-advisor";
import {
  ADVICE_DECISION_LABELS,
  ADVICE_KIND_LABELS,
  ADVICE_SCOPE_LABELS,
  ADVICE_SCOPES,
  ADVICE_SOURCE_LABELS,
  type AdviceScope,
} from "@/domains/sport/advice-labels";
import { listAdviceLog } from "@/domains/sport/advice-log";
import { getKeyring, getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Historique des conseils" };

/**
 * Sport › Plan › Historique (31/12/2026) : tout ce que le conseiller a dit — règle de SYLAS ou texte de l'IA —
 * du plus récent au plus ancien, avec ce qu'Alex en a fait. `?sujet=` filtre (semaine, salle, course).
 */
export default async function AdviceHistoryPage({ searchParams }: { searchParams: Promise<{ sujet?: string }> }) {
  await requireOwnerPage();
  const asked = (await searchParams).sujet;
  const scope = (ADVICE_SCOPES as readonly string[]).includes(asked ?? "") ? (asked as AdviceScope) : null;
  const log = await listAdviceLog(getPool(), getKeyring(), { scope });
  return (
    <div className="stack">
      <div>
        <p className="mono tiny muted">
          <Link href="/sport">Sport</Link> / <Link href="/sport/plan">Plan</Link>
        </p>
        <h1 className="page-title">Historique des conseils</h1>
        <p className="page-intro">
          Ce que le conseiller t&apos;a dit, et ce que tu en as fait. Les textes sont gardés chiffrés ; tu peux en effacer un, ou tout.
        </p>
      </div>
      <nav aria-label="Sujet des conseils" className="cluster">
        <Link className="btn small" href="/sport/plan/historique" aria-current={scope ? undefined : "page"}>
          Tous
        </Link>
        {ADVICE_SCOPES.map((s) => (
          <Link key={s} className="btn small" href={`/sport/plan/historique?sujet=${s}`} aria-current={scope === s ? "page" : undefined}>
            {ADVICE_SCOPE_LABELS[s]}
          </Link>
        ))}
      </nav>
      <div className="g">
        <Panel id="historique" title="Conseils reçus" span={12} aside={log.length ? <ForgetAdviceButton id="all" label="" /> : undefined}>
          {log.length === 0 ? (
            <Empty>
              Aucun conseil pour l&apos;instant. Une proposition acceptée ou refusée dans Sport › Plan, ou un conseil demandé à l&apos;IA,
              s&apos;inscrit ici.
            </Empty>
          ) : (
            <ul className="list" aria-label="Historique des conseils">
              {log.map((a) => (
                <li key={a.id} className="row" style={{ flexWrap: "wrap", gap: 8 }}>
                  <div className="stack" style={{ gap: 4, flex: "1 1 280px" }}>
                    <p style={{ margin: 0 }}>
                      <span className="tag">{ADVICE_KIND_LABELS[a.kind]}</span> <b>{a.body.title}</b>
                    </p>
                    {a.body.why && (
                      <p className="tiny soft" style={{ margin: 0 }}>
                        {a.body.why}
                      </p>
                    )}
                    <p className="tiny muted" style={{ margin: 0 }}>
                      {formatDayTime(a.createdAt)} · {ADVICE_SCOPE_LABELS[a.scope]} · {ADVICE_SOURCE_LABELS[a.source]}
                    </p>
                  </div>
                  <span className="cluster">
                    <span className="tag" data-decision={a.decision}>
                      {ADVICE_DECISION_LABELS[a.decision]}
                    </span>
                    <ForgetAdviceButton id={a.id} label={a.body.title} />
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
    </div>
  );
}
