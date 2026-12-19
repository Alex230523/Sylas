import Link from "next/link";
import type { CSSProperties } from "react";
import { ALLOWANCE_LABELS, HISTORY_LABELS, HISTORY_RANGES, PAYOUT_LABELS, type HistoryRange } from "@/domains/business/format";
import { ROYALTIES_CAP_2026_EUR, TAX_NOTES, TAX_NOTES_CHECKED_ON } from "@/domains/business/tax-notes";
import { localDate } from "@/lib/time";
import { Empty } from "../hud";
import { SwitchButtons, Switcher } from "../switcher";
import { formatDay, formatLongDate, formatTime } from "../format";
import { AllowanceForm, CapForm, FundingForm, PayoutForm, ProjectSettingsControls, RemoveButton, WindowOpened } from "./forms";
import type { ProjectWindowData } from "@/server/project-window";

const EUR = new Intl.NumberFormat("fr-BE", { style: "currency", currency: "EUR", maximumFractionDigits: 2 });
const eur = (n: number) => EUR.format(n);
const pct = (ratio: number) => `${Math.round(ratio * 100)} %`;

/**
 * Le contenu d'une fenêtre de projet (lot 14B) : à faire et rappels, chiffres
 * des applications et leur évolution, les notes du projet, puis les blocs propres au projet —
 * défraiements et financements du club, versements de la société. Rendu
 * tel quel dans la page `/projets/[id]` et dans la fenêtre d'Aujourd'hui.
 */
export function ProjectWindow({ data, asPage }: { data: ProjectWindowData; asPage: boolean }) {
  const Title = asPage ? "h1" : "h2";
  const { context } = data;
  const ranges = (Object.keys(HISTORY_RANGES) as HistoryRange[]).map((r) => ({ id: r, label: HISTORY_LABELS[r] }));
  return (
    <Switcher initial={data.range}>
      <div className="project-window" style={context.color ? ({ "--chip": context.color } as CSSProperties) : undefined}>
        <WindowOpened contextId={context.id} focusId={data.focus ? `pw-action-${data.focus}` : null} />
        <header className="pw-head">
          <span className="pw-badge" aria-hidden="true">
            {context.label.slice(0, 1)}
          </span>
          <div className="stack" style={{ gap: 2, flex: 1 }}>
            <Title id="pw-title">{context.label}</Title>
            <p className="tiny soft">
              {data.appsConnected
                ? `${data.appsConnected} application${data.appsConnected > 1 ? "s" : ""} branchée${data.appsConnected > 1 ? "s" : ""}`
                : "Aucune application branchée"}
              {" · "}
              {/* Les mails du projet : sa casquette, posée aussi par les expéditeurs reliés (Réglages › Mails). */}
              <Link href={`/mails?vue=tout&casquette=${context.id}`}>Mails du projet</Link>
            </p>
          </div>
          {data.nextEvent && (
            <p className="pw-chip">
              <span className="tiny soft">Prochain rendez-vous</span>
              <Link href={data.nextEvent.href}>
                {data.nextEvent.title} · {formatDay(localDate(new Date(data.nextEvent.start)))}, {formatTime(data.nextEvent.start)}
              </Link>
            </p>
          )}
          <SwitchButtons label="Évolution sur" options={ranges} />
          <ProjectSettingsControls contextId={context.id} status={data.settings.status} favorite={data.settings.favorite} asPage={asPage} />
        </header>

        <section aria-labelledby="pw-todo" className="pw-section">
          <h3 id="pw-todo">À faire, rappels et renouvellements</h3>
          {data.todo.length === 0 ? (
            <Empty>Rien d&apos;ouvert pour ce projet.</Empty>
          ) : (
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th scope="col">Quoi</th>
                    <th scope="col">Échéance</th>
                    <th scope="col">Source</th>
                  </tr>
                </thead>
                <tbody>
                  {data.todo.map((t) => (
                    <tr key={t.key}>
                      <td>
                        <Link href={t.href}>{t.title}</Link>
                      </td>
                      <td className="mono" data-tone={t.late ? "critical" : undefined}>
                        {t.dueOn ? `${t.late ? "En retard · " : ""}${formatDay(t.dueOn)}${t.dueTime ? ` ${t.dueTime}` : ""}` : "—"}
                      </td>
                      <td className="soft">{t.source}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {data.notes && (
          <section aria-labelledby="pw-notes" className="pw-section">
            <h3 id="pw-notes">Notes</h3>
            {data.notes.length === 0 ? (
              <Empty>Pas encore de note pour ce projet.</Empty>
            ) : (
              <ul className="pw-notes">
                {data.notes.map((n) => (
                  <li key={n.id}>
                    <Link href={`/notes/${n.id}`}>{n.title}</Link>
                    {n.pinned && <span className="chip">Épinglée</span>}
                    {n.excerpt && <span className="tiny soft pw-note-excerpt">{n.excerpt}</span>}
                  </li>
                ))}
              </ul>
            )}
            <p className="tiny">
              <Link href={`/notes?projet=${context.id}`}>
                {data.notesTotal > data.notes.length ? `Les ${data.notesTotal} notes de ${context.label}` : `Notes de ${context.label}`}
              </Link>{" "}
              · écris une nouvelle note là-bas, elle sera rangée dans ce projet.
            </p>
          </section>
        )}

        <section aria-labelledby="pw-kpis" className="pw-section">
          <h3 id="pw-kpis">Chiffres</h3>
          {data.kpis.length === 0 ? (
            <Empty>
              {data.appsConnected
                ? "L'application n'envoie pas encore de chiffres."
                : "Chiffres : application pas encore branchée (Réglages › Applications)."}
            </Empty>
          ) : (
            <ul className="pw-kpis">
              {data.kpis.map((k) => (
                <li key={k.key}>
                  <span className="tiny soft">{k.label}</span>
                  <strong className="mono">
                    {k.value.toLocaleString("fr-BE")}
                    {k.unit ? ` ${k.unit}` : ""}
                  </strong>
                  {ranges.map(({ id }) => {
                    const r = k.ranges[id];
                    return (
                      <div key={id} data-when={id} className="stack" style={{ gap: 4 }}>
                        {r.percent !== null ? (
                          <span className="tiny" data-tone={r.percent < 0 ? "critical" : "ok"}>
                            {r.percent > 0 ? "+" : ""}
                            {r.percent} % sur {HISTORY_LABELS[id]}
                          </span>
                        ) : (
                          <span className="tiny soft">
                            {k.since ? `Historique depuis le ${formatDay(k.since)}` : "Pas encore d'historique"}
                          </span>
                        )}
                        {r.points && (
                          <svg viewBox="0 0 200 36" className="pw-spark" aria-hidden="true">
                            <polyline points={r.points} fill="none" />
                          </svg>
                        )}
                      </div>
                    );
                  })}
                </li>
              ))}
            </ul>
          )}
        </section>

        {data.allowances && <AllowancesBlock data={data} />}
        {data.funding && <FundingBlock data={data} />}
        {data.payouts && <PayoutsBlock data={data} />}
      </div>
    </Switcher>
  );
}

function AllowancesBlock({ data }: { data: ProjectWindowData }) {
  const block = data.allowances!;
  const year = Number(data.today.slice(0, 4));
  const soon = block.progress.find((p) => p.reachedOn);
  const dailyCaps = Object.fromEntries(block.caps.filter((c) => c.year === year).map((c) => [c.kind, c.dailyCapEur]));
  return (
    <section aria-labelledby="pw-allowances" id="defraiements" className="pw-section">
      <div className="row">
        <h3 id="pw-allowances">Mes défraiements {year}</h3>
        <span className="tiny soft">Remise à zéro le 1er janvier · alerte à 80 % et à 95 %</span>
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
          const previous = block.years.filter((y) => y.kind === p.kind && y.year < year);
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
                <i aria-hidden="true" />
              </div>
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
              {previous.length > 0 && (
                <p className="tiny soft">Années précédentes : {previous.map((y) => `${y.year} · ${eur(y.totalEur)}`).join(" ; ")}</p>
              )}
              <details>
                <summary className="tiny">Corriger le plafond {year}</summary>
                <CapForm year={year} kind={p.kind} yearlyCapEur={cap.yearlyCapEur} dailyCapEur={cap.dailyCapEur} />
              </details>
            </article>
          );
        })}
        {block.missingCaps.map((kind) => (
          <article key={kind} className="pw-card">
            <h4>{ALLOWANCE_LABELS[kind]}</h4>
            <p className="tiny">Le plafond {year} n&apos;est pas encore saisi : la loi l&apos;indexe chaque 1er janvier.</p>
            <CapForm year={year} kind={kind} yearlyCapEur={null} dailyCapEur={null} />
          </article>
        ))}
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

function FundingBlock({ data }: { data: ProjectWindowData }) {
  const funding = data.funding!;
  const sponsors = funding.filter((f) => f.kind === "sponsor");
  const subsidies = funding.filter((f) => f.kind === "subsidy");
  const total = (list: typeof funding) => list.reduce((n, f) => n + f.amountEur, 0);
  return (
    <section aria-labelledby="pw-funding" className="pw-section">
      <h3 id="pw-funding">Sponsors et subsides</h3>
      <dl className="kpis">
        <div>
          <dt>Sponsors</dt>
          <dd>{sponsors.length ? `${eur(total(sponsors))}${sponsors.every((s) => s.perYear) ? " / an" : ""}` : "—"}</dd>
        </div>
        <div>
          <dt>Subsides</dt>
          <dd>{subsidies.length ? eur(total(subsidies)) : "—"}</dd>
        </div>
        <div>
          <dt>Prochaine démarche</dt>
          <dd>
            {(() => {
              const next = funding.filter((f) => f.nextOn && f.nextOn >= data.today).sort((a, b) => a.nextOn!.localeCompare(b.nextOn!))[0];
              return next ? `${next.name} · ${formatDay(next.nextOn!)}` : "—";
            })()}
          </dd>
        </div>
      </dl>
      <div className="pw-cards">
        {(
          [
            ["sponsor", "Sponsors", sponsors, "Versement"],
            ["subsidy", "Subsides", subsidies, "Prochaine demande"],
          ] as const
        ).map(([kind, title, list, col]) => (
          <div key={kind} className="stack" style={{ gap: 6 }}>
            <h4>{title}</h4>
            {list.length === 0 ? (
              <Empty>{kind === "sponsor" ? "Aucun sponsor noté." : "Aucun subside noté."}</Empty>
            ) : (
              <ul className="pw-funding">
                {list.map((f) => (
                  <li key={f.id}>
                    <details>
                      <summary>
                        <span className="pw-funding-name">{f.name}</span>
                        <span className="mono">
                          {eur(f.amountEur)}
                          {f.perYear ? " / an" : ""}
                        </span>
                        <span className="soft">
                          {kind === "sponsor"
                            ? (f.payment ?? "—")
                            : [f.nextStep, f.nextOn ? formatDay(f.nextOn) : null].filter(Boolean).join(" · ") || "—"}
                          <span className="sr"> ({col})</span>
                        </span>
                      </summary>
                      <dl className="sheet-facts">
                        {f.conditions && (
                          <div>
                            <dt>Conditions</dt>
                            <dd>{f.conditions}</dd>
                          </div>
                        )}
                        {f.since && (
                          <div>
                            <dt>Depuis</dt>
                            <dd>{formatDay(f.since)}</dd>
                          </div>
                        )}
                        {f.endsOn && (
                          <div>
                            <dt>Jusqu&apos;au</dt>
                            <dd>{formatDay(f.endsOn)}</dd>
                          </div>
                        )}
                        {kind === "sponsor" && f.nextOn && (
                          <div>
                            <dt>À rediscuter</dt>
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
                      <RemoveButton path={`/api/business/funding/${f.id}`} label={f.name} question={`Sortir « ${f.name} » de la liste ?`} />
                    </details>
                  </li>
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
        ))}
      </div>
    </section>
  );
}

function PayoutsBlock({ data }: { data: ProjectWindowData }) {
  const block = data.payouts!;
  const y = block.year;
  const royalties = y.byKind.royalties;
  const dividends = y.byKind.dividend;
  return (
    <section aria-labelledby="pw-payouts" className="pw-section pw-mine">
      <div className="row">
        <h3 id="pw-payouts">
          Ce que {data.context.label} me rapporte · {y.year}
        </h3>
        <span className="tiny">
          {eur(y.grossEur)} bruts · {eur(y.netEur)} après précompte
        </span>
      </div>
      <div className="pw-cards three">
        <article className="pw-card">
          <h4>Droits d&apos;auteur</h4>
          <strong className="pw-amount mono">{eur(royalties.grossEur)}</strong>
          <div
            className="pw-bar"
            role="progressbar"
            aria-label="Part du plafond annuel des droits d'auteur"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.min(100, Math.round((royalties.grossEur / ROYALTIES_CAP_2026_EUR) * 100))}
          >
            <span style={{ width: `${Math.min(100, (royalties.grossEur / ROYALTIES_CAP_2026_EUR) * 100)}%` }} />
          </div>
          <dl className="sheet-facts">
            <div>
              <dt>Plafond annuel 2026</dt>
              <dd>{eur(ROYALTIES_CAP_2026_EUR)}</dd>
            </div>
            <div>
              <dt>Précompte retenu</dt>
              <dd>{eur(royalties.withheldEur)}</dd>
            </div>
          </dl>
        </article>
        <article className="pw-card">
          <h4>Dividendes</h4>
          <strong className="pw-amount mono">{eur(dividends.grossEur)}</strong>
          <dl className="sheet-facts">
            <div>
              <dt>Précompte retenu</dt>
              <dd>{eur(dividends.withheldEur)}</dd>
            </div>
          </dl>
        </article>
        <article className="pw-card">
          <h4>Versements reçus</h4>
          {block.rows.length === 0 ? (
            <Empty>Aucun versement noté.</Empty>
          ) : (
            <ul className="facts-list">
              {block.rows.slice(0, 6).map((p) => (
                <li key={p.id}>
                  <span className="mono tiny">{formatDay(p.paidOn)}</span>
                  <span className="fact-text">{PAYOUT_LABELS[p.kind]}</span>
                  <span className="mono">{eur(p.grossEur)}</span>
                  <RemoveButton
                    path={`/api/business/payouts/${p.id}`}
                    label={`le versement du ${formatDay(p.paidOn)}`}
                    question={`Retirer le versement du ${formatDay(p.paidOn)} ?`}
                  />
                </li>
              ))}
            </ul>
          )}
          {block.previous.length > 0 && (
            <p className="tiny soft">{block.previous.map((p) => `${p.year} : ${eur(p.grossEur)}`).join(" · ")}</p>
          )}
          <details id="pw-action-versement" open={data.focus === "versement" || undefined}>
            <summary className="btn small">Noter un versement</summary>
            <PayoutForm contextId={data.context.id} today={data.today} />
          </details>
        </article>
      </div>
      <div className="pw-card">
        <h4>Repères à voir avec ton comptable</h4>
        <ul className="pw-notes">
          {TAX_NOTES.map((n) => (
            <li key={n.title}>
              <strong>{n.title}.</strong> {n.text}
            </li>
          ))}
        </ul>
        <p className="tiny soft">
          Repères généraux relevés le {formatLongDate(new Date(`${TAX_NOTES_CHECKED_ON}T12:00:00Z`))}, pas un conseil fiscal : les règles
          changent chaque année.
        </p>
      </div>
    </section>
  );
}
