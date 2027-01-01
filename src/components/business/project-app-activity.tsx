import Link from "@/components/link";
import { HISTORY_LABELS, HISTORY_RANGES, type HistoryRange } from "@/domains/business/format";
import { delayLabel } from "@/domains/business/app-activity-rules";
import { signed } from "@/domains/business/project-card";
import { Empty } from "../hud";
import { formatAgo, formatDay } from "../format";
import { GithubRepoForm } from "./forms";
import type { ProjectWindowData } from "@/server/project-window";
import type { ActivityMetric, ProjectActivity } from "@/server/project-activity";

/**
 * Plan unique 33 (maquette M3) : la fenêtre d'une application vendue — Prêt. Quatre métriques, revenus
 * de la société par trimestre à gauche, propriétaires de lieux et demandes d'aide à droite, dépôt GitHub.
 *
 * Deux temps, jamais mêlés : les indicateurs de l'application suivent la PÉRIODE choisie (7 jours,
 * 1 mois, 1 an) ; les revenus de la société suivent l'ANNÉE civile, comparés à la même période de
 * l'année d'avant. Chaque chiffre dit sa source ; un chiffre qui n'arrive pas reste vide.
 */

const EUR = new Intl.NumberFormat("fr-BE", { style: "currency", currency: "EUR", maximumFractionDigits: 0 });
const eur = (n: number) => EUR.format(n);
const RANGE_IDS = Object.keys(HISTORY_RANGES) as HistoryRange[];
const QUARTER_LABELS = ["1er trim.", "2e trim.", "3e trim.", "4e trim."] as const;
const PRIORITY_LABELS = { urgent: "Urgent", high: "Haute", normal: "Normale", low: "Basse" } as const;

const value = (m: { value: number | null; unit: string | null }) =>
  m.value === null ? "—" : m.unit === "€" ? eur(m.value) : `${m.value.toLocaleString("fr-BE")}${m.unit ? ` ${m.unit}` : ""}`;

/** La ligne d'en-tête : domaine, lecture du hub, dernière version publiée. */
export function activityLine(activity: ProjectActivity): string[] {
  const parts: string[] = [];
  if (activity.domain) parts.push(activity.domain);
  const hub = activity.hub;
  if (!hub) parts.push("pas encore branchée au méga hub");
  else if (hub.state === "ok") parts.push(`lue par le hub ${formatAgo(hub.lastSuccessAt)}`);
  else if (hub.state === "never") parts.push("pas encore lue par le hub");
  else parts.push(`lecture du hub en panne${hub.lastSuccessAt ? ` (dernière réussie ${formatAgo(hub.lastSuccessAt)})` : ""}`);
  const release = activity.repo.lastRelease;
  if (release) parts.push(`dernière version publiée ${formatAgo(release.at)}`);
  return parts;
}

export function ActivityIndicators({ activity }: { activity: ProjectActivity }) {
  return (
    <ul className="pw-kpis four">
      {activity.metrics.map((m) => (
        <MetricTile key={m.key} m={m} />
      ))}
    </ul>
  );
}

function MetricTile({ m }: { m: ActivityMetric }) {
  return (
    <li data-metric={m.key}>
      <span className="tiny soft">{m.label}</span>
      <strong className="mono">{value(m)}</strong>
      {m.value === null ? (
        <span className="tiny soft">Pas de chiffre : {m.missing}</span>
      ) : m.year ? (
        <div className="stack" style={{ gap: 4 }}>
          <span className="tiny">
            {m.year.change !== null
              ? `${signed(m.year.change)} % sur la ${m.year.previousLabel}`
              : `Pas d'écart : rien à comparer sur la ${m.year.previousLabel}`}
          </span>
          <span className="tiny soft">Année civile, {m.year.label} — ne suit pas la période choisie</span>
          {m.year.points && (
            <svg viewBox="0 0 200 36" preserveAspectRatio="none" className="pw-spark" aria-hidden="true">
              <polyline points={m.year.points} fill="none" />
            </svg>
          )}
        </div>
      ) : (
        RANGE_IDS.map((id) => {
          const r = m.ranges?.[id];
          return (
            <div key={id} data-when={id} className="stack" style={{ gap: 4 }}>
              {r && r.delta !== null ? (
                <span className="tiny">
                  {signed(r.delta)}
                  {r.percent !== null && ` (${signed(r.percent)} %)`} sur {HISTORY_LABELS[id]}
                </span>
              ) : (
                <span className="tiny soft">
                  {m.since ? `Pas d'écart : historique depuis le ${formatDay(m.since)}` : "Pas encore d'historique"}
                </span>
              )}
              {r?.points && (
                <svg viewBox="0 0 200 36" preserveAspectRatio="none" className="pw-spark" aria-hidden="true">
                  <polyline points={r.points} fill="none" />
                </svg>
              )}
            </div>
          );
        })
      )}
      <span className="tiny soft">{m.source}</span>
    </li>
  );
}

/** Revenus par trimestre à gauche ; propriétaires et demandes d'aide à droite ; puis le dépôt. */
export function ActivityPanels({ data }: { data: ProjectWindowData }) {
  const activity = data.activity!;
  const failing = activity.hub && activity.hub.state !== "ok" && activity.hub.state !== "never";
  return (
    <>
      {failing && (
        <p className="alert" data-tone="warning" role="status">
          La dernière lecture de {activity.hub!.app} par le méga hub a échoué : les chiffres de l&apos;application sont ceux de la dernière
          lecture réussie ({activity.hub!.lastSuccessAt ? formatAgo(activity.hub!.lastSuccessAt) : "aucune"}). Détail dans{" "}
          <Link href="/reglages/hub">Réglages › Méga hub</Link>.
        </p>
      )}
      <div className="pw-activity">
        <RevenueChart activity={activity} />
        <div className="pw-activity-side">
          <OwnersPanel activity={activity} />
          <SupportPanel activity={activity} />
        </div>
      </div>
      <RepoPanel data={data} />
    </>
  );
}

function RevenueChart({ activity }: { activity: ProjectActivity }) {
  const { revenue } = activity;
  const bars = revenue.bars;
  const max = Math.max(1, ...bars.map((b) => b.total));
  const isFuture = (q: number) => q > revenue.currentQuarter;
  const hasData = bars.some((b) => b.total > 0);
  const hasOther = bars.some((b) => b.other > 0);
  const summary = bars
    .filter((b) => !isFuture(b.quarter))
    .map((b) => `${QUARTER_LABELS[b.quarter - 1]} ${eur(b.total)} (abonnements ${eur(b.subscriptions)}, commissions ${eur(b.commissions)})`)
    .join(" ; ");
  return (
    <section aria-labelledby="pw-revenue" className="pw-card">
      <div className="row" style={{ flexWrap: "wrap", gap: 6 }}>
        <h4 id="pw-revenue">Revenus de la société, par trimestre · {revenue.year}</h4>
        <span className="tiny soft">année civile, abonnements et commissions séparés</span>
      </div>
      {!revenue.linked ? (
        <Empty>
          Pas encore de revenus : aucun budget d&apos;Actual n&apos;est rangé sous ce projet (Réglages › Connecteurs, Finances).
        </Empty>
      ) : !hasData ? (
        <Empty>Aucune rentrée enregistrée en {revenue.year} dans le budget de la société.</Empty>
      ) : (
        <>
          {/* Des barres en HTML plutôt qu'en SVG : le texte garde sa taille réelle à 390 px comme à 1440 px. */}
          <div className="pw-revchart" role="img" aria-label={`Revenus ${revenue.year} par trimestre : ${summary}.`}>
            {bars.map((b) => {
              const label = `${QUARTER_LABELS[b.quarter - 1]}${b.quarter === revenue.currentQuarter ? " (en cours)" : ""}`;
              const future = isFuture(b.quarter);
              return (
                <div
                  key={b.quarter}
                  className="pw-revcol"
                  data-future={future || undefined}
                  title={
                    future
                      ? `${label} : à venir`
                      : `${label} : ${eur(b.total)} — abonnements ${eur(b.subscriptions)}, commissions de location ${eur(b.commissions)}${b.other ? `, autres ${eur(b.other)}` : ""}`
                  }
                >
                  <div className="pw-revarea">
                    <span className="pw-revtotal">{future ? "à venir" : eur(b.total)}</span>
                    {/* Hauteur proportionnelle au plus grand trimestre, sous la place du total. Les segments s'empilent depuis l'axe. */}
                    <div className="pw-revbar" style={{ height: `calc((100% - 22px) * ${future ? 0.25 : b.total / max})` }}>
                      {!future &&
                        (["subscriptions", "commissions", "other"] as const)
                          .filter((kind) => b[kind] > 0)
                          .map((kind) => <span key={kind} className={`seg-${kind}`} style={{ flexGrow: b[kind] }} />)}
                    </div>
                  </div>
                  <span className="pw-revlabel">{label}</span>
                </div>
              );
            })}
          </div>
          <p className="pw-legend tiny">
            <span>
              <i className="sw seg-subscriptions" aria-hidden="true" /> Abonnements
            </span>
            <span>
              <i className="sw seg-commissions" aria-hidden="true" /> Commissions de location
            </span>
            {hasOther && (
              <span>
                <i className="sw seg-other" aria-hidden="true" /> Autres rentrées
              </span>
            )}
          </p>
          <details className="pw-fold-table">
            <summary className="tiny">Voir en tableau</summary>
            <div
              className="table-wrap"
              tabIndex={0}
              role="group"
              aria-label={`Tableau : Revenus de la société par trimestre, ${revenue.year}`}
            >
              <table className="table">
                <caption className="sr">Revenus de la société par trimestre, {revenue.year}</caption>
                <thead>
                  <tr>
                    <th scope="col">Trimestre</th>
                    <th scope="col">Abonnements</th>
                    <th scope="col">Commissions de location</th>
                    <th scope="col">Autres</th>
                    <th scope="col">Total</th>
                  </tr>
                </thead>
                <tbody>
                  {bars.map((b) => (
                    <tr key={b.quarter}>
                      <th scope="row">{QUARTER_LABELS[b.quarter - 1]}</th>
                      {isFuture(b.quarter) ? (
                        <td colSpan={4} className="soft">
                          à venir
                        </td>
                      ) : (
                        <>
                          <td className="mono">{eur(b.subscriptions)}</td>
                          <td className="mono">{eur(b.commissions)}</td>
                          <td className="mono">{eur(b.other)}</td>
                          <td className="mono">{eur(b.total)}</td>
                        </>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        </>
      )}
      <p className="tiny soft">
        Selon Finances (budget de la société) : rentrées hors virements internes, rangées par catégorie. « Abonnements » et « Commissions »
        se reconnaissent au nom de la catégorie d&apos;Actual ; le reste est compté à part.
      </p>
    </section>
  );
}

function OwnersPanel({ activity }: { activity: ProjectActivity }) {
  const none = activity.owners.every((o) => o.value === null);
  return (
    <section aria-labelledby="pw-owners" className="pw-card">
      <h4 id="pw-owners">Propriétaires de lieux</h4>
      {none ? (
        <Empty>
          {activity.hub
            ? `${activity.hub.app} n'envoie pas encore ces chiffres (clés owners.*, venues.*, bookings.*, commissions.*).`
            : "Application pas branchée au méga hub : pas de chiffres."}
        </Empty>
      ) : (
        <dl className="sheet-facts">
          {activity.owners.map((o) => (
            <div key={o.key}>
              <dt>{o.label}</dt>
              <dd className="mono">{o.value === null ? <span className="soft">pas envoyé</span> : value(o)}</dd>
            </div>
          ))}
        </dl>
      )}
    </section>
  );
}

function SupportPanel({ activity }: { activity: ProjectActivity }) {
  const s = activity.support;
  const summary = [
    `${s.open} ouverte${s.open > 1 ? "s" : ""}`,
    s.oldestOpenHours !== null ? `la plus ancienne attend depuis ${delayLabel(s.oldestOpenHours)}` : null,
    s.medianCloseHours !== null ? `clôture médiane en ${delayLabel(s.medianCloseHours)} (90 jours)` : null,
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <section aria-labelledby="pw-support" className="pw-card">
      <div className="row" style={{ flexWrap: "wrap", gap: 6 }}>
        <h4 id="pw-support">Demandes d&apos;aide</h4>
        {s.connected && <span className="tiny">{summary}</span>}
      </div>
      {!s.connected ? (
        <Empty>Application pas branchée au méga hub : pas de demandes.</Empty>
      ) : s.list.length === 0 ? (
        <Empty>Aucune demande ouverte.</Empty>
      ) : (
        <ul className="pw-help">
          {s.list.map((r) => (
            <li key={r.itemId}>
              <Link href={`/elements/${r.itemId}`}>{r.title}</Link>
              <span className="pw-state" data-tone={r.priority === "urgent" ? "late" : r.priority === "high" ? "soon" : undefined}>
                {PRIORITY_LABELS[r.priority]}
              </span>
              <span className="tiny soft">
                {r.origin === "mail" ? "par mail" : "dans l'application"} · {formatAgo(r.receivedAt)}
              </span>
            </li>
          ))}
        </ul>
      )}
      <p className="tiny soft">
        Le contrat SYLAS ne transmet pas le type (bug, question, idée) : SYLAS montre la priorité et l&apos;arrivée.
      </p>
    </section>
  );
}

function RepoPanel({ data }: { data: ProjectWindowData }) {
  const repo = data.activity!.repo;
  return (
    <section aria-labelledby="pw-repo" className="pw-card">
      <h4 id="pw-repo">Dépôt GitHub</h4>
      {repo.name && repo.read ? (
        <p className="tiny">
          {repo.openPulls} pull request{repo.openPulls > 1 ? "s" : ""} ouverte{repo.openPulls > 1 ? "s" : ""} · {repo.failures} échec
          {repo.failures > 1 ? "s" : ""} des Actions sur 7 jours
          {repo.lastCommit && (
            <>
              {" "}
              · dernier commit{" "}
              <a href={repo.lastCommit.url} target="_blank" rel="noopener noreferrer">
                {formatAgo(repo.lastCommit.at)}
                <span className="sr"> (nouvel onglet)</span>
              </a>
            </>
          )}
          . Les pull requests sont dans « À faire » ; SYLAS ne fusionne rien, la décision se prend sur GitHub.
        </p>
      ) : repo.name ? (
        <p className="tiny soft">
          {repo.name} n&apos;a pas encore été lu : ajoute-le aux dépôts du connecteur GitHub (Réglages › Connecteurs).
        </p>
      ) : (
        <p className="tiny soft">Aucun dépôt suivi pour ce projet.</p>
      )}
      <GithubRepoForm contextId={data.context.id} repo={repo.name} />
    </section>
  );
}
