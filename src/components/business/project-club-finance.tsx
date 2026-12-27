import Link from "@/components/link";
import { seasonFunding, seniority, spansSeasons } from "@/domains/business/club-ledger";
import type { ClubFundingLine } from "@/domains/business/club-finance";
import { Empty } from "../hud";
import { formatAgo, formatDay } from "../format";
import { FundingForm, InstallmentForm, ReceiptLinkForm, RemoveButton } from "./forms";
import type { ProjectWindowData } from "@/server/project-window";

/**
 * Plan unique 32 : les finances du club pour la saison — quatre tuiles (revenus, dépenses, subsides,
 * sponsors), d'où vient l'argent, puis les sponsors et les subsides dépliables (promis, accordé,
 * encaissé, tranches, rapport, renouvellement, rapprochement avec les rentrées du compte du club), et
 * les sources en pied. Rien n'est inventé : sans compte du club, revenus et dépenses le disent.
 */

const EUR = new Intl.NumberFormat("fr-BE", { style: "currency", currency: "EUR", maximumFractionDigits: 2 });
const eur = (n: number) => EUR.format(n);

/** La prochaine échéance d'une ligne : tranche, rapport, renouvellement ou démarche, la plus proche à venir. */
function nextDeadline(f: ClubFundingLine, today: string): { day: string; what: string } | null {
  const all = [
    f.figures.nextInstallment ? { day: f.figures.nextInstallment.dueOn, what: "tranche" } : null,
    f.reportOn ? { day: f.reportOn, what: "rapport" } : null,
    f.renewalOn ? { day: f.renewalOn, what: "renouvellement" } : null,
    f.nextOn ? { day: f.nextOn, what: f.nextStep ?? (f.kind === "sponsor" ? "à rediscuter" : "démarche") } : null,
  ].filter((d): d is { day: string; what: string } => d !== null);
  // Une tranche en retard reste la prochaine échéance : elle n'est pas arrivée.
  const tranche = all.find((d) => d.what === "tranche" && d.day < today);
  return tranche ?? all.filter((d) => d.day >= today).sort((a, b) => a.day.localeCompare(b.day))[0] ?? null;
}

function amountLabel(f: ClubFundingLine): string {
  if (f.amountEur === null) return "montant à venir";
  return `${eur(f.amountEur)}${f.perYear ? " / an" : ""}`;
}

export function ClubFinanceBlock({ data, isClub }: { data: ProjectWindowData; isClub: boolean }) {
  const fin = data.funding!;
  const season = fin.season;
  const lines = fin.funding.map((f) => ({ line: f, figures: f.figures }));
  const subsidies = seasonFunding(lines, "subsidy", season);
  const sponsors = seasonFunding(lines, "sponsor", season);
  const top = Math.max(1, ...fin.origins.map((o) => o.amountEur));
  const noAccount = "compte du club pas encore relié";
  const promisedNote = (s: typeof sponsors) =>
    [
      `encaissé ${eur(s.receivedEur)}`,
      s.promisedEur ? `promis ${eur(s.promisedEur)}` : null,
      s.promisedWithoutAmount ? `${s.promisedWithoutAmount} promesse${s.promisedWithoutAmount > 1 ? "s" : ""} sans montant` : null,
    ]
      .filter(Boolean)
      .join(" · ");
  return (
    <section aria-labelledby="pw-funding" className="pw-section">
      <h3 id="pw-funding">
        {isClub ? "Finances du club" : "Sponsors et subsides"} · saison {season.label}
      </h3>
      <ul className="pw-money">
        <li data-tone="income">
          <span className="tiny">Revenus</span>
          <strong className="mono">{fin.incomeEur === null ? "—" : eur(fin.incomeEur)}</strong>
          <span className="tiny">{fin.account ? "compte du club, saison en cours" : noAccount}</span>
        </li>
        <li data-tone="spent">
          <span className="tiny">Dépenses</span>
          <strong className="mono">{fin.spentEur === null ? "—" : eur(fin.spentEur)}</strong>
          <span className="tiny">{fin.account ? "compte du club, saison en cours" : noAccount}</span>
        </li>
        <li>
          <span className="tiny">Subsides accordés</span>
          <strong className="mono">{eur(subsidies.grantedEur)}</strong>
          <span className="tiny">{promisedNote(subsidies)}</span>
        </li>
        <li>
          <span className="tiny">Sponsors accordés</span>
          <strong className="mono">{eur(sponsors.grantedEur)}</strong>
          <span className="tiny">{promisedNote(sponsors)}</span>
        </li>
      </ul>

      <div className="pw-money-split">
        <div className="stack" style={{ gap: 8 }}>
          <h4>D&apos;où vient l&apos;argent</h4>
          {!fin.account ? (
            <p className="tiny soft">
              Le compte du club n&apos;est pas encore relié : un budget d&apos;Actual rangé sous la casquette du club (
              <Link href="/reglages/finances">Réglages › Finances</Link>).
            </p>
          ) : fin.origins.length === 0 ? (
            <Empty>Aucune rentrée sur le compte du club cette saison.</Empty>
          ) : (
            <ul className="pw-origins">
              {fin.origins.map((o) => (
                <li key={o.name}>
                  <span>{o.name}</span>
                  <span className="pw-origin-bar" aria-hidden="true">
                    <span style={{ width: `${Math.round((o.amountEur / top) * 100)}%` }} />
                  </span>
                  <span className="mono">{eur(o.amountEur)}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="stack" style={{ gap: 14 }}>
          {(["sponsor", "subsidy"] as const).map((kind) => {
            const list = fin.funding.filter((f) => f.kind === kind);
            return (
              <div key={kind} className="stack" style={{ gap: 6 }}>
                <div className="pw-fund-head" aria-hidden="true">
                  <span>{kind === "sponsor" ? "Sponsor" : "Subside"}</span>
                  <span>Montant</span>
                  <span>Échéance</span>
                </div>
                <h4 className="sr">{kind === "sponsor" ? "Sponsors" : "Subsides"}</h4>
                {list.length === 0 ? (
                  <Empty>{kind === "sponsor" ? "Aucun sponsor noté." : "Aucun subside noté."}</Empty>
                ) : (
                  <ul className="pw-funding">
                    {list.map((f) => (
                      <FundingRow key={f.id} f={f} data={data} />
                    ))}
                  </ul>
                )}
                <details
                  id={kind === "sponsor" ? "pw-action-sponsor" : undefined}
                  open={(kind === "sponsor" && data.focus === "sponsor") || undefined}
                >
                  <summary className="btn small">{kind === "sponsor" ? "Ajouter un sponsor" : "Ajouter un subside"}</summary>
                  <FundingForm contextId={data.context.id} kind={kind} contacts={data.contacts} />
                </details>
              </div>
            );
          })}
        </div>
      </div>

      <p className="tiny soft">
        Sources :{" "}
        {fin.account
          ? `revenus, dépenses et versements du compte « ${fin.account.names.join(" », « ")} » (Finances, ${fin.account.lastSyncAt ? `lu ${formatAgo(fin.account.lastSyncAt)}` : "jamais lu"})`
          : "aucun compte du club relié"}{" "}
        ; sponsors, subsides, tranches et rapprochements notés dans SYLAS ; saison sportive de septembre à août.
      </p>
    </section>
  );
}

function FundingRow({ f, data }: { f: ClubFundingLine; data: ProjectWindowData }) {
  const fin = data.funding!;
  const next = nextDeadline(f, data.today);
  const fig = f.figures;
  const since = seniority(f.since, fin.season);
  return (
    <li>
      <details>
        <summary>
          <span className="pw-funding-name">
            {f.name}
            {f.stage !== "granted" && (
              <span className="pw-state" data-tone="wait">
                {" "}
                {f.stage === "promised" ? "promis" : "opportunité"}
              </span>
            )}
          </span>
          <span className="mono">{amountLabel(f)}</span>
          <span className="soft">{next ? `${formatDay(next.day)} · ${next.what}` : "—"}</span>
        </summary>
        <dl className="sheet-facts">
          <div>
            <dt>Où en est-on</dt>
            <dd>
              {f.stage === "promised"
                ? `Promis${f.amountEur === null ? ", montant à venir" : ` : ${eur(f.amountEur)}`}`
                : f.stage === "opportunity"
                  ? `Opportunité, rien de promis${f.amountEur === null ? "" : ` (espéré : ${eur(f.amountEur)})`}`
                  : `Accordé : ${amountLabel(f)}`}
              {" · "}encaissé {eur(fig.receivedEur)}
              {fig.leftEur !== null && fig.leftEur > 0 && ` · reste ${eur(fig.leftEur)}`}
            </dd>
          </div>
          {spansSeasons(f, fin.season) && (
            <div>
              <dt>Saisons</dt>
              <dd>À cheval sur deux saisons : compté une fois dans chacune ({f.perYear ? "montant annuel" : "même montant"}).</dd>
            </div>
          )}
          {f.conditions && (
            <div>
              <dt>Conditions</dt>
              <dd>{f.conditions}</dd>
            </div>
          )}
          {f.since && (
            <div>
              <dt>Depuis</dt>
              <dd>
                {formatDay(f.since)}
                {since && ` · ${since}`}
              </dd>
            </div>
          )}
          {f.endsOn && (
            <div>
              <dt>Contrat jusqu&apos;au</dt>
              <dd>{formatDay(f.endsOn)}</dd>
            </div>
          )}
          {f.payment && (
            <div>
              <dt>Versements</dt>
              <dd>{f.payment}</dd>
            </div>
          )}
          {f.reportOn && (
            <div>
              <dt>Rapport</dt>
              <dd>{formatDay(f.reportOn)}</dd>
            </div>
          )}
          {f.renewalOn && (
            <div>
              <dt>Renouvellement</dt>
              <dd>{formatDay(f.renewalOn)}</dd>
            </div>
          )}
          {f.nextOn && (
            <div>
              <dt>{f.kind === "sponsor" ? "À rediscuter" : (f.nextStep ?? "Prochaine démarche")}</dt>
              <dd>{formatDay(f.nextOn)}</dd>
            </div>
          )}
          {f.contactItemId && (
            <div>
              <dt>Contact</dt>
              <dd>
                <Link href={`/contacts/${f.contactItemId}`}>{f.contactName ?? "Fiche contact"}</Link>
              </dd>
            </div>
          )}
          {f.notes && (
            <div>
              <dt>Notes</dt>
              <dd>{f.notes}</dd>
            </div>
          )}
        </dl>
        <div className="stack" style={{ gap: 6 }}>
          <h5 className="tiny">Tranches attendues</h5>
          {fig.installments.length === 0 ? (
            <p className="tiny soft">Aucune tranche notée.</p>
          ) : (
            <ul className="facts-list">
              {fig.installments.map((i) => (
                <li key={i.id}>
                  <span className="mono tiny">{formatDay(i.dueOn)}</span>
                  <span className="fact-text">
                    <span className="pw-state" data-tone={i.received ? "progress" : i.dueOn < data.today ? "late" : "plan"}>
                      {i.received ? "Reçue" : i.dueOn < data.today ? "En retard" : "Attendue"}
                    </span>
                  </span>
                  <span className="mono">{eur(i.amountEur)}</span>
                  <RemoveButton
                    path={`/api/business/funding-installments/${i.id}`}
                    label={`la tranche du ${formatDay(i.dueOn)}`}
                    question={`Retirer la tranche du ${formatDay(i.dueOn)} ?`}
                  />
                </li>
              ))}
            </ul>
          )}
          <InstallmentForm fundingId={f.id} name={f.name} />
          <h5 className="tiny">Versements reçus (rapprochés du compte du club)</h5>
          {f.receipts.length === 0 ? (
            <p className="tiny soft">Aucun versement rapproché.</p>
          ) : (
            <ul className="facts-list">
              {f.receipts.map((r) => (
                <li key={r.transactionItemId}>
                  <span className="mono tiny">{formatDay(r.bookedOn)}</span>
                  <span className="fact-text">{r.payee ?? "Rentrée"}</span>
                  <span className="mono">{eur(r.amountEur)}</span>
                  <RemoveButton
                    path={`/api/business/funding-receipts/${r.transactionItemId}`}
                    label={`le versement du ${formatDay(r.bookedOn)}`}
                    question={`Défaire le rapprochement du versement du ${formatDay(r.bookedOn)} ?`}
                  />
                </li>
              ))}
            </ul>
          )}
          {fin.account && <ReceiptLinkForm fundingId={f.id} name={f.name} candidates={fin.candidates} />}
        </div>
        <RemoveButton path={`/api/business/funding/${f.id}`} label={f.name} question={`Sortir « ${f.name} » de la liste ?`} />
      </details>
    </li>
  );
}
