import Link from "@/components/link";
import type { CSSProperties } from "react";
import { rankingLabel } from "@/domains/business/club";
import { ALLOWANCE_LABELS, PROJECTION_MIN_DAYS, type AllowanceKind } from "@/domains/business/format";
import { localDate } from "@/lib/time";
import { Empty } from "../hud";
import { formatDay, formatTime } from "../format";
import { AllowanceForm, CapForm, RemoveButton } from "./forms";
import type { ProjectWindowData } from "@/server/project-window";

/**
 * Plan unique 31 : ce que la fenêtre d'un club (Tigerstorm) ajoute à la fenêtre commune — le classement
 * et le prochain match dans l'en-tête, la ligne joueurs, coachs, matchs, présence, et les défraiements
 * d'Alex (jauges avec leurs deux seuils, projection quand elle est fiable, une barre par année).
 *
 * Deux calendriers : la vie sportive suit la SAISON (septembre à août), les défraiements l'ANNÉE CIVILE.
 */

const EUR = new Intl.NumberFormat("fr-BE", { style: "currency", currency: "EUR", maximumFractionDigits: 2 });
const eur = (n: number) => EUR.format(n);
const pct = (ratio: number) => `${Math.round(ratio * 100)} %`;

type Club = NonNullable<ProjectWindowData["club"]>;

/** Les deux cases d'en-tête d'un club : championnat (classement de la saison) et prochain match. */
export function ClubChips({ club, nextEvent }: { club: Club; nextEvent: ProjectWindowData["nextEvent"] }) {
  const match = club.nextMatch;
  return (
    <>
      <p className="pw-chip">
        <span className="tiny">Championnat · saison {club.season}</span>
        {club.figures.ranking ? (
          <span className="pw-chip-big">{rankingLabel(club.figures.ranking)}</span>
        ) : (
          <span className="soft">pas encore envoyé</span>
        )}
      </p>
      <p className="pw-chip">
        <span className="tiny">{match ? "Prochain match" : "Prochain rendez-vous"}</span>
        {match || nextEvent ? (
          <Link href={(match ?? nextEvent)!.href}>
            {(match ?? nextEvent)!.title} · {formatDay(localDate(new Date((match ?? nextEvent)!.start)))},{" "}
            {formatTime((match ?? nextEvent)!.start)}
          </Link>
        ) : (
          <span>aucun d&apos;ici 60 jours</span>
        )}
      </p>
    </>
  );
}

/**
 * Joueurs, coachs, matchs et présence de la saison, tels que l'application les envoie. Une case sans
 * chiffre le dit ; aucune valeur par défaut.
 */
export function ClubIndicators({ club }: { club: Club }) {
  return (
    <section aria-labelledby="pw-club" className="pw-section">
      <h3 id="pw-club">Le club · saison {club.season}</h3>
      <ul className="pw-kpis">
        {club.figures.tiles.map((t) => (
          <li key={t.key}>
            <span className="tiny soft">{t.label}</span>
            <strong className="mono">{t.value === null ? "—" : `${t.value.toLocaleString("fr-BE")}${t.unit ? ` ${t.unit}` : ""}`}</strong>
            <span className="tiny soft">
              {t.value === null ? "pas encore envoyé" : `selon ${club.figures.source}${t.period ? ` · ${t.period}` : ""}`}
            </span>
          </li>
        ))}
      </ul>
      {!club.figures.source && (
        <p className="tiny soft">
          Joueurs, coachs, matchs et présence viendront de Parasport Manager dès qu&apos;il enverra ses indicateurs du club (clés{" "}
          <code>club.*</code> du contrat SYLAS).
        </p>
      )}
    </section>
  );
}

export function AllowancesBlock({ data }: { data: ProjectWindowData }) {
  const block = data.allowances!;
  const year = Number(data.today.slice(0, 4));
  const soon = block.progress.find((p) => p.reachedOn);
  const dailyCaps = Object.fromEntries(block.caps.filter((c) => c.year === year).map((c) => [c.kind, c.dailyCapEur]));
  return (
    <section aria-labelledby="pw-allowances" id="defraiements" className="pw-section">
      <div className="row" style={{ flexWrap: "wrap", gap: 8 }}>
        <h3 id="pw-allowances">Mes défraiements {year} · année civile</h3>
        <span className="tiny soft">Remise à zéro le 1er janvier, quelle que soit la saison du club</span>
      </div>
      {soon && (
        <p className="alert" data-tone="warning">
          Au rythme actuel, le plafond « {ALLOWANCE_LABELS[soon.kind]} » sera atteint vers le {formatDay(soon.reachedOn!)}.
          {soon.daysLeft !== null &&
            ` Il reste ${soon.daysLeft} journée${soon.daysLeft > 1 ? "s" : ""} défrayable${soon.daysLeft > 1 ? "s" : ""}.`}
        </p>
      )}
      {block.progress.length === 0 && block.missingCaps.length === 0 && <Empty>Aucun plafond pour {year}.</Empty>}
      <div className="pw-cards">
        {block.progress.map((p) => {
          const cap = block.caps.find((c) => c.year === year && c.kind === p.kind)!;
          const [warn, critical] = p.thresholds;
          return (
            <article key={p.kind} className="pw-card" data-level={p.level}>
              <div className="row">
                <h4>{ALLOWANCE_LABELS[p.kind]}</h4>
                <span className="tiny soft">
                  {cap.dailyCapEur ? `${eur(cap.dailyCapEur)} par jour · ` : ""}
                  {cap.source}
                </span>
              </div>
              <p className="pw-amount">
                <strong className="mono">{eur(p.doneEur)}</strong> <span className="soft">sur {eur(p.capEur)}</span>{" "}
                <span className="pill" data-tone={p.level === "ok" ? "ok" : "critical"}>
                  {pct(p.ratio)}
                </span>
              </p>
              <div
                className="pw-bar"
                role="progressbar"
                aria-label={`${ALLOWANCE_LABELS[p.kind]} : part du plafond utilisée`}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.min(100, Math.round(p.ratio * 100))}
              >
                <span style={{ width: `${Math.min(100, p.ratio * 100)}%` }} />
                {/* Les deux seuils d'alerte de ce plafond, réglables avec lui. */}
                <i aria-hidden="true" style={{ left: `${warn * 100}%` } as CSSProperties} />
                <i aria-hidden="true" data-critical="" style={{ left: `${critical * 100}%` } as CSSProperties} />
              </div>
              <p className="tiny soft">
                Alertes à {pct(warn)} et {pct(critical)}
                {p.level !== "ok" && ` · ${p.level === "critical" ? "seconde" : "première"} alerte franchie`}
              </p>
              <dl className="kpis">
                <div>
                  <dt>Journées</dt>
                  <dd>{p.days}</dd>
                </div>
                <div>
                  <dt>{p.daysLeft !== null ? "Encore possibles" : "Moyenne par journée"}</dt>
                  <dd>{p.daysLeft !== null ? `${p.daysLeft} j` : p.averageEur !== null ? eur(p.averageEur) : "—"}</dd>
                </div>
                <div>
                  <dt>Reste</dt>
                  <dd>{eur(p.leftEur)}</dd>
                </div>
              </dl>
              {p.projection === "early" && p.leftEur > 0 && (
                <p className="tiny soft">
                  Projection du plafond dès {PROJECTION_MIN_DAYS} journées notées et un mois écoulé dans l&apos;année.
                </p>
              )}
              <YearsHistory data={data} kind={p.kind} capEur={p.capEur} doneEur={p.doneEur} />
              <details>
                <summary className="tiny">Corriger le plafond et les alertes {year}</summary>
                <CapForm
                  year={year}
                  kind={p.kind}
                  yearlyCapEur={cap.yearlyCapEur}
                  dailyCapEur={cap.dailyCapEur}
                  thresholds={p.thresholds}
                />
              </details>
            </article>
          );
        })}
        {block.missingCaps.map((kind) => {
          // Les seuils de l'année précédente sont repris : Alex ne les règle qu'une fois.
          const last = block.caps.filter((c) => c.kind === kind && c.year < year).sort((a, b) => b.year - a.year)[0];
          return (
            <article key={kind} className="pw-card">
              <h4>{ALLOWANCE_LABELS[kind]}</h4>
              <p className="tiny">
                Le plafond {year} n&apos;est pas encore saisi : la loi l&apos;indexe chaque 1er janvier. Rien n&apos;est compté ni alerté
                tant qu&apos;il manque.
              </p>
              <CapForm
                year={year}
                kind={kind}
                yearlyCapEur={null}
                dailyCapEur={null}
                thresholds={last ? [last.warnRatio ?? 0.8, last.criticalRatio ?? 0.95] : undefined}
              />
            </article>
          );
        })}
      </div>
      {block.recent.length > 0 && (
        <details>
          <summary className="tiny">Dernières journées notées ({block.recent.length})</summary>
          <ul className="facts-list">
            {block.recent.map((a) => (
              <li key={a.id}>
                <span className="mono tiny">{formatDay(a.day)}</span>
                <span className="fact-text">
                  {ALLOWANCE_LABELS[a.kind]}
                  {a.note ? ` · ${a.note}` : ""}
                </span>
                <span className="mono">{eur(a.amountEur)}</span>
                <RemoveButton
                  path={`/api/business/allowances/${a.id}`}
                  label={`la journée du ${formatDay(a.day)}`}
                  question={`Retirer la journée du ${formatDay(a.day)} ?`}
                />
              </li>
            ))}
          </ul>
        </details>
      )}
      <details id="pw-action-defraiement" open={data.focus === "defraiement" || undefined}>
        <summary className="btn small">Noter une journée défrayée</summary>
        <AllowanceForm today={data.today} contextId={data.context.id} dailyCaps={dailyCaps} />
      </details>
    </section>
  );
}

/** Une petite barre par année civile (les précédentes, puis celle en cours), à l'échelle du plafond de l'année. */
function YearsHistory({ data, kind, capEur, doneEur }: { data: ProjectWindowData; kind: AllowanceKind; capEur: number; doneEur: number }) {
  const block = data.allowances!;
  const year = Number(data.today.slice(0, 4));
  const previous = block.years.filter((y) => y.kind === kind && y.year < year).sort((a, b) => a.year - b.year);
  if (!previous.length) return null;
  const rows = [...previous.map((y) => ({ year: y.year, totalEur: y.totalEur })), { year, totalEur: doneEur }];
  const top = Math.max(capEur, ...rows.map((r) => r.totalEur)) || 1;
  return (
    <figure className="pw-years">
      <figcaption className="tiny soft">Années précédentes</figcaption>
      <ul>
        {rows.map((r) => (
          <li key={r.year} data-current={r.year === year ? "" : undefined}>
            <span className="mono tiny">{eur(r.totalEur)}</span>
            <span className="pw-year-bar" aria-hidden="true" style={{ height: `${Math.max(2, Math.round((r.totalEur / top) * 44))}px` }} />
            <span className="tiny soft">{r.year}</span>
          </li>
        ))}
      </ul>
    </figure>
  );
}
