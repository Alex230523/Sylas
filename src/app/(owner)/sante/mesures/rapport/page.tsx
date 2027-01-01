import Link from "@/components/link";
import { formatDay, formatTime } from "@/components/format";
import { Empty, LinkButton } from "@/components/hud";
import { ReconfirmIdentity } from "@/components/auth/reconfirm";
import { audit } from "@/lib/audit/audit";
import { isRecentAuth } from "@/lib/auth/owner";
import { RECENT_AUTH_SECONDS } from "@/lib/auth/config";
import { localDate } from "@/lib/time";
import { formatHours } from "@/domains/health/measures";
import { isReportPeriod, loadHealthReport, MIN_DAYS, REPORT_PERIODS, type ReportLine } from "@/domains/health/report";
import { getKeyring, getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";
import { ScrollTabs } from "@/components/scroll-tabs";

export const metadata = { title: "Rapport de suivi" };

const NUMBER = new Intl.NumberFormat("fr-BE", { maximumFractionDigits: 1 });
const WHEN = new Intl.DateTimeFormat("fr-BE", {
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Europe/Brussels",
});
const LABELS = { semaine: "7 jours", mois: "30 jours" } as const;

const show = (line: ReportLine, value: number | null) =>
  value === null ? "—" : line.key === "sleep" ? formatHours(value) : `${NUMBER.format(value)} ${line.unit}`;

/** Écart lisible : des points pour un pourcentage, des minutes pour le sommeil. */
function delta(line: ReportLine): string {
  if (line.delta === null) return "—";
  const sign = line.delta > 0 ? "+" : line.delta < 0 ? "−" : "";
  const size = Math.abs(line.delta);
  if (line.key === "sleep") return `${sign}${Math.round(size * 60)} min`;
  return `${sign}${NUMBER.format(size)} ${line.unit === "%" ? "pt" : line.unit}`;
}

/**
 * Rapport de suivi (ADR 0061) : une semaine ou un mois de mesures face à la
 * période d'avant. Zone santé : connexion de moins de 30 minutes, ouverture
 * notée à l'audit. Calculé ici, sans IA, jamais stocké ni envoyé.
 */
export default async function ReportPage({ searchParams }: { searchParams: Promise<{ periode?: string }> }) {
  const session = await requireOwnerPage();
  const pool = getPool();
  if (!isRecentAuth(session.sessionCreatedAt)) {
    return (
      <div className="stack">
        <div>
          <h1 className="page-title">Rapport de suivi</h1>
          <p className="page-intro">Zone protégée : le rapport ne s&apos;affiche qu&apos;après une confirmation de moins de 30 minutes.</p>
        </div>
        <section className="panel" aria-labelledby="zone-protegee">
          <h2 id="zone-protegee" className="lbl">
            <span>Reconfirmer ton identité</span>
          </h2>
          <ReconfirmIdentity />
        </section>
      </div>
    );
  }
  await audit(pool, { actor: "owner", action: "health.record_viewed", target: "sante", details: { page: "rapport" } });
  const asked = (await searchParams).periode;
  const period = isReportPeriod(asked) ? asked : "semaine";
  const report = await loadHealthReport(pool, getKeyring(), period, localDate());
  const closesAt = new Date(session.sessionCreatedAt.getTime() + RECENT_AUTH_SECONDS * 1000);

  return (
    <div className="stack">
      <div className="row" style={{ alignItems: "flex-end", flexWrap: "wrap" }}>
        <div>
          <h1 className="page-title">Rapport de suivi</h1>
          <p className="page-intro">
            Du {formatDay(report.from)} au {formatDay(report.to)}, face aux {REPORT_PERIODS[period]} jours d&apos;avant. Zone ouverte
            jusqu&apos;à <span className="mono">{formatTime(closesAt)}</span>. Calculé ici, sans IA ; rien n&apos;est gardé ni envoyé.
          </p>
        </div>
        <div className="cluster">
          <LinkButton href="/sante/mesures" icon="back">
            Mesures
          </LinkButton>
        </div>
      </div>

      <section className="panel stack" aria-labelledby="t-rapport">
        <div className="row" style={{ flexWrap: "wrap", gap: 8 }}>
          <h2 id="t-rapport" className="lbl">
            <span>Ce qui a été mesuré</span>
            <b>{report.lines.length}</b>
          </h2>
          <ScrollTabs label="Période du rapport">
            {(["semaine", "mois"] as const).map((p) => (
              <Link key={p} href={`/sante/mesures/rapport?periode=${p}`} aria-current={p === period ? "page" : undefined}>
                {LABELS[p]}
              </Link>
            ))}
          </ScrollTabs>
        </div>
        {report.lines.length === 0 ? (
          <Empty>Aucune mesure sur cette période ni sur celle d&apos;avant.</Empty>
        ) : (
          <div className="table-wrap" tabIndex={0} role="region" aria-label="Rapport de suivi">
            <table className="table">
              <caption className="sr">
                Par mesure : valeur de la période, nombre de jours mesurés, étendue, période d&apos;avant, écart et provenance
              </caption>
              <thead>
                <tr>
                  <th scope="col">Mesure</th>
                  <th scope="col" className="num">
                    Période
                  </th>
                  <th scope="col" className="num">
                    Jours mesurés
                  </th>
                  <th scope="col" className="num">
                    Étendue
                  </th>
                  <th scope="col" className="num">
                    Avant
                  </th>
                  <th scope="col" className="num">
                    Écart
                  </th>
                  <th scope="col">Provenance</th>
                </tr>
              </thead>
              <tbody>
                {report.lines.map((line) => (
                  <tr key={line.key}>
                    <th scope="row" style={{ fontWeight: "inherit", textAlign: "left" }}>
                      {line.label}
                      <div className="tiny soft">
                        {line.mode === "mean" ? "moyenne des jours mesurés" : "dernière valeur"}
                        {line.nature ? ` · ${line.nature}` : ""}
                      </div>
                    </th>
                    <td className="num mono tiny">{show(line, line.value)}</td>
                    <td className="num mono tiny">
                      {line.measuredDays} / {line.periodDays}
                    </td>
                    <td className="num mono tiny">
                      {line.min === null || line.max === null || line.measuredDays < 2
                        ? "—"
                        : `${show(line, line.min)} – ${show(line, line.max)}`}
                    </td>
                    <td className="num mono tiny">
                      {line.previous ? (
                        <>
                          {show(line, line.previous.value)}
                          <div className="muted">{line.previous.measuredDays} j mesurés</div>
                        </>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td className="num mono tiny">{delta(line)}</td>
                    <td className="tiny">{line.origins.length ? line.origins.join(" ; ") : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="tiny soft">
          Un écart n&apos;est donné que si chaque période a au moins {MIN_DAYS} jours mesurés (une seule valeur suffit pour « dernière
          valeur »). Les jours sans mesure ne comptent pas : jamais de zéro. Les estimations d&apos;une balance se lisent en tendance. Ce
          n&apos;est pas un avis médical.
        </p>
      </section>

      {report.pressures.length > 0 && (
        <section className="panel stack" aria-labelledby="t-tensions">
          <h2 id="t-tensions" className="lbl">
            <span>Prises de tension</span>
            <b>{report.pressures.length}</b>
          </h2>
          <ul className="list" style={{ gap: 6 }}>
            {report.pressures.map((p) => (
              <li key={p.at.toISOString()} className="row" style={{ flexWrap: "wrap" }}>
                <span className="mono tiny">{WHEN.format(p.at)}</span>
                <span className="mono">
                  {p.systolic}/{p.diastolic} mmHg
                </span>
                <span className="tiny soft">{p.origin}</span>
              </li>
            ))}
          </ul>
          <p className="tiny soft">Une tension ne se moyenne pas ici : chaque prise, ses deux chiffres ensemble.</p>
        </section>
      )}

      <section className="panel stack" aria-labelledby="t-verifier">
        <h2 id="t-verifier" className="lbl">
          <span>À vérifier</span>
          <b>{report.checks.length}</b>
        </h2>
        {report.checks.length === 0 ? (
          <Empty>Rien à signaler sur cette période.</Empty>
        ) : (
          <ul className="list" style={{ gap: 6 }}>
            {report.checks.map((c) => (
              <li key={c}>{c}</li>
            ))}
          </ul>
        )}
        <p className="tiny soft">Des constats techniques (appareil changé, valeurs incohérentes entre elles), pas une interprétation.</p>
      </section>

      <section className="panel stack" aria-labelledby="t-fichier">
        <h2 id="t-fichier" className="lbl">
          <span>Emporter ce rapport</span>
        </h2>
        <p className="tiny soft">
          Le fichier est rendu à ce navigateur seulement. Il n&apos;est rangé nulle part dans SYLAS et n&apos;est jamais envoyé par mail :
          une fois téléchargé, c&apos;est à toi de le garder en lieu sûr.
        </p>
        <div className="cluster">
          <a className="btn small" href={`/api/medical/report?periode=${period}&format=csv`} download>
            Télécharger en CSV
          </a>
          <a className="btn small" href={`/api/medical/report?periode=${period}&format=json`} download>
            Télécharger en JSON
          </a>
        </div>
      </section>
    </div>
  );
}
