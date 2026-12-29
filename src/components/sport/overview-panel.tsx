import Link from "@/components/link";
import { Fragment } from "react";
import { formatDayYear } from "@/components/format";
import { formatDistance, formatDuration, formatInteger } from "@/domains/sport/format";
import { PERIODS, SECTION_IDS, SPORT_SECTIONS, type Change, type Overview, type SportSection } from "@/domains/sport/overview";

/**
 * Plan unique 39 : l'aperçu d'une période (7, 28 ou 90 jours). Ce qui n'a pas
 * été mesuré est dit absent, jamais affiché à zéro ; prévu et réalisé restent
 * deux chiffres distincts.
 */

const SECTION_HREF: Record<SportSection, string> = {
  salle: "/sport/salle",
  course: "/sport/course",
  calisthenie: "/sport/calisthenie",
  trek: "/sport/treks",
  autres: "/sport/autres",
};

function delta(change: Change, format: (n: number) => string): string {
  if (!change) return "pas de période d'avant à comparer";
  if (change.percent === null) return `contre ${format(change.previous)} avant`;
  const sign = change.percent > 0 ? "+" : "";
  return `${sign}${change.percent} % (contre ${format(change.previous)} avant)`;
}

export function PeriodSwitch({ base, period }: { base: string; period: number }) {
  return (
    <nav className="cluster sport-periods" aria-label="Période">
      {PERIODS.map((p) => (
        <Link key={p} className="btn small" href={`${base}?periode=${p}`} aria-current={p === period ? "page" : undefined}>
          {p} jours
        </Link>
      ))}
    </nav>
  );
}

export function OverviewPanel({
  overview,
  base,
  showPlan = true,
  showSections = true,
}: {
  overview: Overview;
  base: string;
  /** Prévu et réalisé : les jours d'entraînement réglés ne concernent que la salle et l'aperçu. */
  showPlan?: boolean;
  showSections?: boolean;
}) {
  const { current: c, plan } = overview;
  const facts: [string, string, string | null][] = [
    [
      "Volume",
      c.sessions ? formatDuration(c.durationSeconds) : "—",
      c.missingDuration ? `${c.missingDuration} séance${c.missingDuration > 1 ? "s" : ""} sans durée` : null,
    ],
    [
      "Fréquence",
      `${formatInteger(c.sessions)} séance${c.sessions > 1 ? "s" : ""}`,
      `${c.perWeek.toLocaleString("fr-BE")} par semaine · ${c.activeDays} jour${c.activeDays > 1 ? "s" : ""} actif${c.activeDays > 1 ? "s" : ""}`,
    ],
    ["Distance", c.distanceM === null ? "non mesurée" : formatDistance(c.distanceM), null],
    ["Dénivelé", c.elevationM === null ? "non mesuré" : `${formatInteger(c.elevationM)} m`, null],
    ["Régularité", `${c.activeWeeks} semaine${c.activeWeeks > 1 ? "s" : ""} sur ${c.weeks}`, "avec au moins une séance"],
    [
      "Progression",
      delta(overview.progression.duration, (n) => formatDuration(n)),
      overview.progression.distance ? `distance ${delta(overview.progression.distance, formatDistance)}` : null,
    ],
  ];
  return (
    <div className="stack">
      <PeriodSwitch base={base} period={overview.period} />
      <p className="tiny muted" style={{ margin: 0 }}>
        Du {formatDayYear(overview.from)} au {formatDayYear(overview.to)} — séances faites seulement.
      </p>
      {c.sessions === 0 ? (
        <p className="tiny soft">Aucune séance faite sur cette période.</p>
      ) : (
        <dl className="sport-overview">
          {facts.map(([label, value, note]) => (
            <div key={label} className="sport-overview-tile">
              <dt className="tiny muted">{label}</dt>
              <dd>
                <b>{value}</b>
                {note && <span className="tiny muted"> · {note}</span>}
              </dd>
            </div>
          ))}
        </dl>
      )}
      {showPlan && (
        <div className="stack" style={{ gap: 4 }}>
          <h3 className="tiny">Prévu et réalisé</h3>
          {plan.planned === 0 ? (
            <p className="tiny soft" style={{ margin: 0 }}>
              Aucun jour d&apos;entraînement prévu : règle-les dans <Link href="/sport/plan#jours">Salle › Rotation et jours</Link>.
            </p>
          ) : (
            <p style={{ margin: 0 }}>
              Prévu : <b>{plan.planned}</b> jour{plan.planned > 1 ? "s" : ""} d&apos;entraînement · réalisé : <b>{plan.done}</b> · manqué
              {plan.missed > 1 ? "s" : ""} : {plan.missed} · hors plan : {plan.extra}
              {plan.pending ? ` · à confirmer : ${plan.pending}` : ""}
            </p>
          )}
        </div>
      )}
      {showSections && (
        <div className="table-wrap" tabIndex={0} role="region" aria-label="Par section">
          <table className="table sport-sections">
            <thead>
              <tr>
                <th scope="col">Section</th>
                <th scope="col">Séances</th>
                <th scope="col">Durée</th>
                <th scope="col">Distance</th>
              </tr>
            </thead>
            <tbody>
              {SECTION_IDS.map((s) => {
                const stats = overview.bySection[s];
                return (
                  <Fragment key={s}>
                    <tr>
                      <th scope="row">
                        <Link href={SECTION_HREF[s]}>{SPORT_SECTIONS[s]}</Link>
                      </th>
                      <td>{stats.sessions}</td>
                      <td>{stats.sessions ? formatDuration(stats.durationSeconds) : "—"}</td>
                      <td>{stats.distanceM === null ? "—" : formatDistance(stats.distanceM)}</td>
                    </tr>
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
