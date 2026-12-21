import { PAYOUT_LABELS } from "@/domains/business/format";
import { TAX_NOTES_CHECKED_ON } from "@/domains/business/tax-notes";
import { Empty } from "../hud";
import { formatDay, formatLongDate } from "../format";
import { RemoveButton } from "./forms";
import { PayoutCorrectForm, PayoutForm, PayoutReceiptForm, TaxValidateButton, UnlinkReceiptButton, YearTabs } from "./payout-forms";
import type { ProjectWindowData } from "@/server/project-window";
import type { ParamView, PayoutLine, PayoutYearView, PayoutsView } from "@/server/project-payouts";

/**
 * Plan unique 34 (maquette M3) : « Ce que Prêt me rapporte ». Encadré vert pâle, total de l'exercice,
 * trois cartes (droits d'auteur avec jauge, dividendes, versements datés), historique, puis les repères
 * à voir avec le comptable sur toute la largeur.
 *
 * Ce sont les versements de la société à Alex : ils ne se mêlent jamais aux revenus de la société.
 * Brut, retenu et net sont séparés ; le retenu est celui du relevé. Un repère fiscal n'entre dans un
 * calcul qu'une fois validé ; un régime incertain est signalé.
 */

const EUR = new Intl.NumberFormat("fr-BE", { style: "currency", currency: "EUR", maximumFractionDigits: 2 });
const eur = (n: number) => EUR.format(n);
const pct = (rate: number) => `${(Math.round(rate * 1000) / 10).toLocaleString("fr-BE")} %`;
const paramValue = (p: ParamView) => (p.unit === "eur" ? eur(p.value) : pct(p.value));
const checked = formatLongDate(new Date(`${TAX_NOTES_CHECKED_ON}T12:00:00Z`));

export function PayoutsBlock({ data }: { data: ProjectWindowData }) {
  const view = data.payouts!;
  return (
    <section aria-labelledby="pw-payouts" className="pw-section pw-mine">
      <div className="row" style={{ flexWrap: "wrap", gap: 8 }}>
        <h3 id="pw-payouts">Ce que {data.context.label} me rapporte</h3>
        <span className="tiny">versements de la société à toi, par exercice</span>
      </div>
      <YearTabs
        initial={view.current}
        years={view.years.map((y) => ({ year: y.year, content: <YearPanel y={y} view={view} label={data.context.label} /> }))}
      />
      <History view={view} />
      <details id="pw-action-versement" open={data.focus === "versement" || undefined}>
        <summary className="btn small">Noter un versement</summary>
        <PayoutForm contextId={data.context.id} today={data.today} defaults={view.defaults} />
      </details>
      <p className="tiny soft">
        Ces versements sont à toi : ils ne comptent pas dans les revenus de la société, suivis dans Finances (budget de la société). Ils se
        rapprochent d&apos;une rentrée de ton compte personnel, jamais du compte de la société.
      </p>
    </section>
  );
}

function YearPanel({ y, view, label }: { y: PayoutYearView; view: PayoutsView; label: string }) {
  const t = y.totals;
  const royalties = t.byKind.royalties;
  const dividends = t.byKind.dividend;
  const reconciled = y.lines.filter((l) => l.receipt).length;
  return (
    <div className="stack" style={{ gap: 14 }}>
      <p className="pw-mine-total">
        <strong>Exercice {y.year}</strong>
        <span className="tiny">
          {" "}
          revenus {y.year}, déclarés en {y.year + 1}
        </span>
        <br />
        <span className="mono">{eur(t.grossEur)}</span> bruts · <span className="mono">{eur(t.withheldEur)}</span> retenus ·{" "}
        {t.netEur === null ? (
          <span>net incomplet : {plural(t.unknown, "versement")} sans précompte connu</span>
        ) : (
          <>
            <span className="mono">{eur(t.netEur)}</span> nets
          </>
        )}
        {t.count > 0 && (
          <span className="tiny soft"> · {reconciled === t.count ? "tous rapprochés" : `${reconciled} sur ${t.count} rapprochés`}</span>
        )}
      </p>
      <div className="pw-cards three">
        <article className="pw-card" aria-labelledby={`pw-roy-${y.year}`}>
          <h4 id={`pw-roy-${y.year}`}>Droits d&apos;auteur sur le logiciel</h4>
          <strong className="pw-amount mono">{eur(royalties.grossEur)}</strong>
          <CapGauge cap={y.royaltiesCap} grossEur={royalties.grossEur} year={y.year} />
          <dl className="sheet-facts">
            <Fact term={`Plafond annuel ${y.year}`} param={y.royaltiesCap} year={y.year} />
            <div>
              <dt>Part de tes revenus</dt>
              <dd>
                <span className="soft">source manquante</span>
                {y.royaltiesShare && <span className="tiny"> · max {paramValue(y.royaltiesShare)} (repère)</span>}
              </dd>
            </div>
            <div>
              <dt>Précompte retenu</dt>
              <dd className="mono">{eur(royalties.withheldEur)}</dd>
            </div>
            <div>
              <dt>Net</dt>
              <dd className="mono">{royalties.netEur === null ? "incomplet" : eur(royalties.netEur)}</dd>
            </div>
          </dl>
        </article>
        <article className="pw-card" aria-labelledby={`pw-div-${y.year}`}>
          <h4 id={`pw-div-${y.year}`}>Dividendes</h4>
          <strong className="pw-amount mono">{eur(dividends.grossEur)}</strong>
          <dl className="sheet-facts">
            <div>
              <dt>Précompte retenu</dt>
              <dd className="mono">{eur(dividends.withheldEur)}</dd>
            </div>
            <div>
              <dt>Net</dt>
              <dd className="mono">{dividends.netEur === null ? "incomplet" : eur(dividends.netEur)}</dd>
            </div>
            <Fact term="Précompte ordinaire" param={y.dividendWithholding} year={y.year} />
            {y.vvprbis.length > 0 ? (
              y.vvprbis.map((p) => (
                <Fact
                  key={p.id}
                  term={
                    p.to && p.to < `${y.year}-12-31`
                      ? `Si VVPR-bis, jusqu'au ${formatDay(p.to)}`
                      : `Si VVPR-bis, depuis le ${formatDay(p.from ?? `${y.year}-01-01`)}`
                  }
                  param={p}
                  year={y.year}
                />
              ))
            ) : (
              <Fact term="Si VVPR-bis" param={null} year={y.year} />
            )}
            <Fact term="Exonéré à la déclaration" param={y.exemption} year={y.year} />
          </dl>
        </article>
        <article className="pw-card" aria-labelledby={`pw-paid-${y.year}`}>
          <h4 id={`pw-paid-${y.year}`}>Versements reçus</h4>
          {y.lines.length === 0 ? (
            <Empty>Aucun versement noté en {y.year}.</Empty>
          ) : (
            <ul className="pw-payouts">
              {y.lines.map((l) => (
                <PayoutItem key={l.id} line={l} view={view} />
              ))}
            </ul>
          )}
          {view.personalBudgets === 0 && (
            <p className="tiny soft">Aucun budget d&apos;Actual sous la casquette Perso : rapprochement impossible pour l&apos;instant.</p>
          )}
        </article>
      </div>
      <Guidance y={y} label={label} view={view} />
    </div>
  );
}

function plural(n: number, word: string) {
  return `${n} ${word}${n > 1 ? "s" : ""}`;
}

/** La jauge du plafond : seulement depuis un plafond validé. */
function CapGauge({ cap, grossEur, year }: { cap: ParamView | null; grossEur: number; year: number }) {
  if (!cap) return <p className="tiny soft">Plafond {year} non relevé : pas de jauge.</p>;
  if (!cap.validatedOn) return <p className="tiny soft">Jauge affichée une fois le plafond {year} validé (repères plus bas).</p>;
  const share = grossEur / cap.value;
  return (
    <>
      <div
        className="pw-bar"
        role="progressbar"
        aria-label={`Part du plafond ${year} des droits d'auteur`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.min(100, Math.round(share * 100))}
      >
        <span style={{ width: `${Math.min(100, share * 100)}%` }} />
      </div>
      <p className="tiny">
        {share > 1
          ? `Au-delà du plafond de ${eur(grossEur - cap.value)} : la part en trop n'a plus le régime des droits d'auteur.`
          : `${eur(cap.value - grossEur)} sous le plafond.`}
      </p>
    </>
  );
}

/** Un repère dans une carte : sa valeur et son état (validé, à valider, non relevé, incertain). */
function Fact({ term, param, year }: { term: string; param: ParamView | null; year: number }) {
  return (
    <div>
      <dt>{term}</dt>
      <dd>
        {param ? (
          <>
            <span className="mono">{paramValue(param)}</span>{" "}
            <span className="pw-param" data-state={param.validatedOn ? "ok" : "todo"}>
              {param.validatedOn ? "validé" : "à valider"}
            </span>
            {param.uncertain && (
              <span className="pw-param" data-state="uncertain">
                incertain
              </span>
            )}
          </>
        ) : (
          <span className="soft">non relevé pour {year}</span>
        )}
      </dd>
    </div>
  );
}

function PayoutItem({ line: l, view }: { line: PayoutLine; view: PayoutsView }) {
  const label = `le versement du ${formatDay(l.paidOn)}`;
  return (
    <li>
      <div className="pw-payout-head">
        <span className="mono tiny">{formatDay(l.paidOn)}</span>
        <span className="fact-text">{PAYOUT_LABELS[l.kind]}</span>
        <span className="mono">{eur(l.grossEur)}</span>
      </div>
      <p className="tiny">
        {l.withholdingRate === null ? (
          <span className="soft">précompte pas encore connu · net inconnu</span>
        ) : (
          <>
            retenu {eur(l.withheldEur!)} ({pct(l.withholdingRate)}) · net {eur(l.netEur!)}
          </>
        )}
        {l.corrected && <span className="soft"> · corrigé</span>}
      </p>
      <p className="tiny">
        {l.receipt ? (
          <>
            <span className="pw-param" data-state="ok">
              rapproché
            </span>{" "}
            {eur(l.receipt.amountEur)} reçus le {formatDay(l.receipt.bookedOn)} · {l.receipt.account}
            {l.gap !== null && Math.abs(l.gap) >= 0.01 && (
              <span className="pw-gap"> · écart de {eur(l.gap)} avec le net attendu : vérifie le montant ou le précompte</span>
            )}
          </>
        ) : (
          <span className="soft">pas encore rapproché d&apos;une rentrée</span>
        )}
      </p>
      <details className="pw-payout-fix">
        <summary className="tiny">
          Corriger ou rapprocher<span className="sr"> {label}</span>
        </summary>
        <PayoutCorrectForm payout={l} />
        {l.receipt ? (
          <UnlinkReceiptButton payoutId={l.id} label={label} />
        ) : view.personalBudgets > 0 ? (
          <PayoutReceiptForm payoutId={l.id} label={`versement du ${formatDay(l.paidOn)}`} candidates={view.candidates} />
        ) : null}
        <RemoveButton path={`/api/business/payouts/${l.id}`} label={label} question={`Retirer ${label} ?`} />
      </details>
    </li>
  );
}

function History({ view }: { view: PayoutsView }) {
  if (view.history.length < 2) return null;
  return (
    <div className="pw-card">
      <h4 id="pw-payouts-history">Historique</h4>
      {/* Défile sur téléphone : le cadre se rejoint au clavier pour pouvoir défiler sans souris. */}
      <div className="table-wrap" tabIndex={0} role="region" aria-labelledby="pw-payouts-history">
        <table className="table" aria-labelledby="pw-payouts-history">
          <thead>
            <tr>
              <th scope="col">Exercice</th>
              <th scope="col">Brut</th>
              <th scope="col">Retenu</th>
              <th scope="col">Net</th>
            </tr>
          </thead>
          <tbody>
            {view.history.map((h) => (
              <tr key={h.year}>
                <th scope="row">{h.year}</th>
                <td className="mono">{eur(h.grossEur)}</td>
                <td className="mono">{eur(h.withheldEur)}</td>
                <td className="mono">{h.netEur === null ? `incomplet (${plural(h.unknown, "versement")})` : eur(h.netEur)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** Les repères de l'exercice, avec leurs sources, leur date et leur état ; à voir avec le comptable. */
function Guidance({ y, label, view }: { y: PayoutYearView; label: string; view: PayoutsView }) {
  const params = [y.royaltiesCap, y.royaltiesWithholding, y.royaltiesShare, y.dividendWithholding, ...y.vvprbis, y.exemption].filter(
    (p): p is ParamView => p !== null,
  );
  return (
    <div className="pw-card pw-guidance">
      <h4 id={`pw-guidance-${y.year}`}>Repères à voir avec ton comptable · {y.year}</h4>
      {params.length === 0 ? (
        <Empty>Aucun repère relevé pour {y.year} : rien n&apos;est calculé avec un taux ou un plafond de cette année.</Empty>
      ) : (
        <ul className="pw-params" aria-labelledby={`pw-guidance-${y.year}`}>
          {params.map((p) => (
            <li key={p.id}>
              <div className="pw-param-head">
                <strong>{p.label}</strong>
                <span className="mono">{paramValue(p)}</span>
                <span className="pw-param" data-state={p.validatedOn ? "ok" : "todo"}>
                  {p.validatedOn ? `validé le ${formatDay(p.validatedOn)}` : "à valider"}
                </span>
                <TaxValidateButton
                  validationKey={p.validationKey}
                  incomeYear={p.incomeYear}
                  validated={Boolean(p.validatedOn)}
                  label={p.label}
                />
              </div>
              {p.uncertain && (
                <p className="tiny">
                  <span className="pw-param" data-state="uncertain">
                    régime incertain
                  </span>{" "}
                  {p.uncertain}
                </p>
              )}
              <p className="tiny soft">
                Revenus {p.incomeYear}
                {p.from && p.to ? `, du ${formatDay(p.from)} au ${formatDay(p.to)}` : ""} · relevé le {formatDay(p.checkedOn)} · sources :{" "}
                {p.sources.map((s, i) => (
                  <span key={s.url}>
                    {i > 0 && ", "}
                    <a href={s.url} target="_blank" rel="noopener noreferrer">
                      {s.title}
                      <span className="sr"> (nouvel onglet)</span>
                    </a>
                    {s.official ? " (officielle)" : ""}
                  </span>
                ))}
              </p>
            </li>
          ))}
        </ul>
      )}
      <ul className="pw-tax-notes">
        {view.notes.map((n) => (
          <li key={n.title}>
            <strong>{n.title}.</strong> {n.text}
            {n.uncertain && (
              <span className="pw-param" data-state="uncertain">
                {" "}
                à confirmer
              </span>
            )}
            {n.sources.length > 0 && (
              <span className="tiny soft">
                {" "}
                Sources :{" "}
                {n.sources.map((s, i) => (
                  <span key={s.url}>
                    {i > 0 && ", "}
                    <a href={s.url} target="_blank" rel="noopener noreferrer">
                      {s.title}
                      <span className="sr"> (nouvel onglet)</span>
                    </a>
                  </span>
                ))}
              </span>
            )}
          </li>
        ))}
      </ul>
      <p className="tiny soft">
        Repères relevés le {checked} pour les versements de {label} : pas un conseil fiscal. Un repère n&apos;entre dans un calcul
        qu&apos;une fois validé par toi ; s&apos;il change ici, il redevient « à valider ».
      </p>
    </div>
  );
}
