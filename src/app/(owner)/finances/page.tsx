import { FicheButton, FicheHost } from "@/components/today/fiche-dialog";
import Link from "@/components/link";
import { formatAgo, formatDay } from "@/components/format";
import { ContextChip, Empty, Panel, StatusDot, type Status } from "@/components/hud";
import { BudgetHistoryTable } from "@/components/finances/budget-history";
import { NetWorthChart } from "@/components/finances/net-worth-chart";
import { TransactionTable } from "@/components/finances/transaction-table";
import { BalanceCurve, FlowBars } from "@/components/finances/forecast-charts";
import { CategoryBreakdown, ForecastCards, SubscriptionSchedule, UpcomingList } from "@/components/finances/forecast-lists";
import { SwitchButtons, Switcher } from "@/components/switcher";
import { addDays, localDate } from "@/lib/time";
import { addMonths, bankSyncStatusLabel, formatCents, formatSignedCents, monthLabel } from "@/domains/finances/format";
import {
  budgetHistory,
  listBudgets,
  listCategories,
  listTransactions,
  monthBudget,
  netWorthSeries,
  overspent,
  personalBudgetIds,
  type BudgetSummary,
} from "@/domains/finances/overview";
import { realEstateWorth } from "@/domains/finances/properties";
import { getFinanceSettings } from "@/domains/finances/settings";
import { loadFinanceForecast } from "@/server/finance-page";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Finances" };

const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** Le mois qui suit, AAAA-MM-01 (la courbe du solde va jusqu'à sa fin). */
function addMonthsLabel(month: string): string {
  return addMonths(month, 1);
}

function budgetStatus(b: BudgetSummary): { status: Status; label: string } {
  if (!b.enabled) return { status: "unknown", label: "Coupé" };
  if (b.status === "needs_auth") return { status: "critical", label: "Mot de passe refusé" };
  if (b.status === "error") return { status: "critical", label: "En panne" };
  if (b.bankSyncError) return { status: "warning", label: "Banque en échec" };
  if (b.status === "never") return { status: "unknown", label: "Première lecture…" };
  return { status: "ok", label: "À jour" };
}

const VIEWS = [
  { id: "rapide", label: "Vue rapide" },
  { id: "solde", label: "Solde prévu" },
  { id: "categories", label: "Catégories" },
  { id: "abonnements", label: "Abonnements" },
] as const;

/**
 * Finances (lot 4, ADR 0026 ; plan unique 26, maquette M7) : en tête, la prévision de l'étape 25
 * pour un périmètre à la fois (perso par défaut) en quatre vues — vue rapide (solde, prévu,
 * entrées, sorties ; neuf mois de barres ; les 30 jours à venir), solde prévu, catégories,
 * abonnements. Dessous, inchangés : patrimoine net, budgets, à classer, dépassements, banques,
 * historique du budget.
 */
export default async function FinancesPage({ searchParams }: { searchParams: Promise<{ comptes?: string; vue?: string }> }) {
  await requireOwnerPage();
  const pool = getPool();
  const today = localDate();
  const month = `${today.slice(0, 7)}-01`;
  const params = await searchParams;
  const view = VIEWS.some((v) => v.id === params.vue) ? params.vue! : "rapide";
  const [budgets, toClassify, settings, personal, forecastView] = await Promise.all([
    listBudgets(pool),
    listTransactions(pool, { view: "a-classer" }),
    getFinanceSettings(pool),
    personalBudgetIds(pool),
    loadFinanceForecast(pool, today, params.comptes),
  ]);
  const perimeter = forecastView.perimeter;
  const forecast = forecastView.forecast;
  const budgetSources = perimeter?.sources.filter((x) => x.kind === "budget" && x.syncedAt) ?? [];
  const syncedAt = budgetSources.length ? new Date(Math.min(...budgetSources.map((x) => x.syncedAt!.getTime()))) : null;
  const [series, estate, history, categoryLists, budgetLines] = await Promise.all([
    netWorthSeries(pool, personal, today, 12),
    realEstateWorth(pool, today),
    budgetHistory(pool, personal, today, 12),
    Promise.all(budgets.map(async (b) => [b.connectorId, await listCategories(pool, b.connectorId)] as const)),
    Promise.all(budgets.map(async (b) => ({ budget: b, lines: overspent(await monthBudget(pool, b.connectorId, month)) }))),
  ]);
  const categories = new Map(categoryLists);
  const problems = budgets.filter((b) => budgetStatus(b).status === "critical" || b.failedWrites > 0 || b.bankSyncError);
  const soon = budgets.filter((b) => b.nextConsentExpiry && b.nextConsentExpiry <= addDays(today, 14));
  const publicUrl = budgets.find((b) => b.publicUrl)?.publicUrl ?? null;
  // Plan unique 22 : le lot proposé par Claude (et les écritures en échec) se valide dans une fenêtre, périmètre montré d'abord.
  const batch = budgets.reduce((n, b) => n + b.proposals + b.failedWrites, 0);
  const worth = series.at(-1)?.worthCents ?? null;
  const yearAgo = series[0]?.worthCents ?? null;
  const overspentCount = budgetLines.reduce((n, b) => n + b.lines.length, 0);
  const personalNames = budgets.filter((b) => personal.includes(b.connectorId)).map((b) => b.name);

  return (
    <div className="stack">
      <div className="row" style={{ alignItems: "flex-end", flexWrap: "wrap" }}>
        <div>
          <h1 className="page-title">Finances</h1>
          {perimeter ? (
            <p className="page-intro">
              {capitalize(monthLabel(month))} · comptes {perimeter.label}, synchronisés {formatAgo(syncedAt?.toISOString() ?? null)}
            </p>
          ) : (
            <p className="page-intro">
              Actual Budget tient les comptes (un budget par entité, banques reliées par Enable Banking). Ici : ce qui attend ton clic, les
              propositions de Claude, le patrimoine et les dépassements du mois.
            </p>
          )}
        </div>
        <div className="cluster">
          {publicUrl && (
            <a className="lnk" href={publicUrl} target="_blank" rel="noreferrer">
              Ouvrir Actual →
            </a>
          )}
          <Link className="lnk" href="/reglages/finances">
            Réglages →
          </Link>
        </div>
      </div>

      {problems.map((b) => (
        <p key={b.connectorId} className="alert" data-tone="critical">
          {b.name} : {budgetStatus(b).label.toLowerCase()}
          {b.bankSyncError ? ` (${b.bankSyncError})` : ""}
          {b.failedWrites
            ? ` · ${b.failedWrites} catégorie${b.failedWrites > 1 ? "s" : ""} non écrite${b.failedWrites > 1 ? "s" : ""} dans Actual`
            : ""}
          . <Link href={budgetStatus(b).status === "critical" ? "/reglages/finances" : "/connecteurs"}>Voir</Link>
        </p>
      ))}
      {soon.map((b) => (
        <p key={`consent-${b.connectorId}`} className="alert" data-tone="warning">
          {b.name} : l&apos;accès à la banque prend fin {formatDay(b.nextConsentExpiry!)}. Relie le compte à nouveau dans Actual, puis note
          la date dans <Link href="/reglages/finances#comptes">Réglages › Finances</Link>.
        </p>
      ))}

      {forecast.state === "empty" && forecast.reason === "never_synced" && (
        <p className="alert">Première lecture d&apos;Actual en cours : la prévision apparaîtra dès que les comptes seront lus.</p>
      )}
      {/* Recette du plan 45 : sans budget en marche, la prévision manquait sans un mot. */}
      {forecast.state === "empty" && forecast.reason === "no_budget" && (
        <p className="alert">
          Prévision indisponible : aucun budget d&apos;Actual en marche (pas encore branché, ou coupé). Branche-le ou rallume-le dans{" "}
          <Link href="/reglages/finances">Réglages › Finances</Link> : solde prévu, entrées, sorties et 30 prochains jours
          s&apos;afficheront ici.
        </p>
      )}
      {perimeter && (
        <section className="fin-forecast" aria-label={`Prévision, comptes ${perimeter.label}`}>
          {forecast.state === "ready" && forecast.perimeters.length > 1 && (
            <nav className="segmented fin-scope" aria-label="Comptes">
              {forecast.perimeters.map((p) => (
                <Link key={p.id} href={`/finances?comptes=${p.id}`} aria-current={p.id === perimeter.id ? "page" : undefined}>
                  {p.label}
                </Link>
              ))}
            </nav>
          )}
          {perimeter.partial && (
            <p className="alert" data-tone="warning">
              Prévision partielle :{" "}
              {perimeter.sources
                .filter((x) => x.broken || !x.syncedAt)
                .map(
                  (x) =>
                    `${x.name} ${x.syncedAt ? `en panne, chiffres du ${formatDay(x.syncedAt.toISOString().slice(0, 10))}` : "jamais lu"}`,
                )
                .join(" ; ")}
              .
            </p>
          )}
          <Switcher initial={view}>
            <SwitchButtons label="Vue des finances" options={VIEWS} />
            <div data-when="rapide" className="stack">
              <ForecastCards cards={forecastView.cards} />
              <div className="fin-split">
                <Panel id="flux" title="Entrées et sorties, passées et prévues" span={12}>
                  <FlowBars bars={forecastView.bars} caption={`Entrées et sorties par mois, comptes ${perimeter.label}`} />
                </Panel>
                <Panel id="a-venir" title="Dans les 30 prochains jours" span={12}>
                  <UpcomingList movements={perimeter.projection.next30.movements} />
                </Panel>
              </div>
              {/* Maquette validée le 24/12 : les dépenses du mois se lisent dès la vue rapide, sans changer d'onglet. */}
              <Panel id="depenses" title={`Dépenses de ${monthLabel(month)}`} span={12}>
                <CategoryBreakdown categories={forecastView.categories} plannedCents={perimeter.projection.rest.spentCents} limit={5} />
              </Panel>
            </div>
            <div data-when="solde">
              <Panel id="solde-prevu" title={`Solde, de ${monthLabel(month)} à fin ${monthLabel(addMonthsLabel(month))}`} span={12}>
                <BalanceCurve projection={perimeter.projection} />
              </Panel>
            </div>
            <div data-when="categories">
              <Panel id="categories" title={`Dépenses par catégorie, ${monthLabel(month)}`} span={12}>
                <CategoryBreakdown categories={forecastView.categories} plannedCents={perimeter.projection.rest.spentCents} />
              </Panel>
            </div>
            <div data-when="abonnements">
              <Panel id="abonnements" title="Abonnements" span={12}>
                <SubscriptionSchedule subscriptions={forecastView.subscriptions} />
              </Panel>
            </div>
          </Switcher>
          {perimeter.billsWithoutAmount > 0 && (
            <p className="tiny soft">
              {perimeter.billsWithoutAmount} facture{perimeter.billsWithoutAmount > 1 ? "s" : ""} à échéance sans montant lisible : non
              comptée{perimeter.billsWithoutAmount > 1 ? "s" : ""}. <Link href="/mails?vue=factures">Les voir</Link>
            </p>
          )}
          <p className="tiny soft">
            Réel : passé par la banque (Actual). Prévu : daté à l&apos;avance dans Actual, factures reçues par mail ni payées ni vues en
            banque, abonnements estimés. Sources :{" "}
            {perimeter.sources
              .map((x) => `${x.name}${x.syncedAt ? ` (lu ${formatAgo(x.syncedAt.toISOString())})` : " (jamais lu)"}`)
              .join(", ")}
            .
          </p>
        </section>
      )}

      {budgets.length === 0 ? (
        <Panel id="commencer" title="Commencer" span={12}>
          <Empty>
            Aucun budget suivi. Démarre Actual sur le NAS (profil « finances »), crée tes budgets Perso, Tigerstorm et Prêt, puis
            branche-les dans <Link href="/reglages/finances">Réglages › Finances</Link>. Pas à pas :
            docs/runbooks/installer-actual-budget.md.
          </Empty>
        </Panel>
      ) : (
        <div className="g">
          <Panel id="patrimoine" title="Patrimoine net" span={8} aside={<span className="tiny">{personalNames.join(", ")}</span>}>
            {worth === null ? (
              estate.properties > 0 ? (
                <p className="soft">
                  Pas encore de comptes lus. Immobilier : <b className="mono">{formatCents(estate.equityCents)}</b> (
                  <Link href="/finances/biens">biens</Link>, valeur moins capital restant dû).
                </p>
              ) : (
                <Empty>Pas encore de comptes lus.</Empty>
              )
            ) : (
              <div className="stack">
                {/* ADR 0069 : avec un bien possédé, le patrimoine net compte l'immobilier ; la courbe reste celle des comptes. */}
                {estate.properties > 0 && (
                  <p className="big" id="patrimoine-total">
                    {formatCents(worth + estate.equityCents)}
                    <small>
                      {" "}
                      dont immobilier {formatCents(estate.equityCents)} (
                      <Link href="/finances/biens">
                        {estate.properties} bien
                        {estate.properties > 1 ? "s" : ""}
                      </Link>{" "}
                      : valeur {formatCents(estate.valueCents)}, moins {formatCents(estate.outstandingCents)} de prêt)
                    </small>
                  </p>
                )}
                <p className={estate.properties > 0 ? "soft" : "big"}>
                  {estate.properties > 0 && "Comptes : "}
                  {formatCents(worth)}
                  {yearAgo !== null && series.length > 1 && (
                    <small>
                      {" "}
                      {formatSignedCents(worth - yearAgo)} depuis fin {monthLabel(series[0]!.month)}
                    </small>
                  )}
                </p>
                {series.length > 1 && <NetWorthChart points={series} label="Patrimoine net en fin de mois, 12 derniers mois" />}
                <p className="tiny soft">
                  Tous les comptes du budget, épargne et placements « hors budget » compris. Calculé depuis les transactions : une
                  correction dans Actual corrige aussi le passé.
                  {estate.properties > 0 &&
                    " Si le prêt d'un bien est aussi un compte d'Actual, il est compté deux fois : garde-le d'un seul côté."}
                </p>
              </div>
            )}
          </Panel>

          <Panel id="budgets" title="Budgets" span={4} aside={<b>{budgets.length}</b>}>
            <ul className="list" style={{ gap: 12 }}>
              {budgets.map((b) => {
                const state = budgetStatus(b);
                return (
                  <li key={b.connectorId} className="stack" style={{ gap: 4 }}>
                    <div className="row" style={{ alignItems: "center" }}>
                      <span className="cluster" style={{ gap: 6 }}>
                        <b>{b.name}</b>
                        {b.contextLabel && <ContextChip label={b.contextLabel} color={b.contextColor} />}
                      </span>
                      <span className="mono">{formatCents(b.balanceCents)}</span>
                    </div>
                    <div className="row tiny" style={{ alignItems: "center" }}>
                      <StatusDot status={state.status} label={state.label} />
                      <span className="muted">lu {formatAgo(b.lastSyncAt?.toISOString() ?? null)}</span>
                    </div>
                    {b.toClassify > 0 && (
                      <Link className="tiny" href={`/finances/transactions?budget=${b.connectorId}&vue=a-classer`}>
                        {b.toClassify} à classer
                        {b.proposals ? `, dont ${b.proposals} proposée${b.proposals > 1 ? "s" : ""} par Claude` : ""}
                      </Link>
                    )}
                  </li>
                );
              })}
            </ul>
          </Panel>

          <Panel id="a-classer" title="À classer" span={12} aside={<b>{toClassify.total}</b>}>
            {batch > 0 && (
              <p className="validate-batch">
                <FicheButton fiche="valider:classement" className="btn small">
                  Valider les propositions de Claude
                </FicheButton>
              </p>
            )}
            {toClassify.total === 0 ? (
              <Empty>Tout est classé.</Empty>
            ) : (
              <div className="stack">
                <TransactionTable
                  rows={toClassify.rows.slice(0, 10)}
                  categories={categories}
                  caption="Transactions à classer"
                  showBudget={budgets.length > 1}
                />
                {toClassify.total > 10 && (
                  <Link className="lnk" href="/finances/transactions?vue=a-classer">
                    Les {toClassify.total} transactions à classer →
                  </Link>
                )}
              </div>
            )}
            <p className="tiny soft" style={{ marginTop: 12 }}>
              {settings.aiClassify
                ? settings.autoClassify
                  ? `Claude classe seul quand il est sûr (${Math.round(settings.autoMinConfidence * 100)} % et ${formatCents(settings.autoMaxAmountCents)} au plus) ; sinon il propose.`
                  : "Claude propose, tu décides."
                : "Claude ne classe rien (coupé dans les réglages)."}{" "}
              <Link href="/finances/transactions?vue=claude">Ce qu&apos;il a classé seul</Link>
            </p>
          </Panel>

          <Panel id="depassements" title={`Dépassements · ${monthLabel(month)}`} span={6} aside={<b>{overspentCount}</b>}>
            {overspentCount === 0 ? (
              <Empty>Aucune catégorie dépassée ce mois-ci.</Empty>
            ) : (
              <ul className="list" style={{ gap: 6 }}>
                {budgetLines.flatMap(({ budget, lines }) =>
                  lines.map((l) => (
                    <li key={`${budget.connectorId}-${l.categoryId}`} className="row">
                      <span>
                        {l.group} › {l.name}
                        {budgets.length > 1 && <span className="tiny muted"> · {budget.name}</span>}
                      </span>
                      <span className="mono" data-tone="warning">
                        {formatCents(l.balanceCents)}
                      </span>
                    </li>
                  )),
                )}
              </ul>
            )}
          </Panel>

          <Panel id="banques" title="Banques" span={6}>
            <ul className="list" style={{ gap: 6 }}>
              {budgets.map((b) => (
                <li key={b.connectorId} className="row">
                  <span>
                    {b.name}
                    <span className="tiny muted">
                      {" "}
                      · {b.linkedAccounts} compte{b.linkedAccounts > 1 ? "s" : ""} relié{b.linkedAccounts > 1 ? "s" : ""}
                    </span>
                  </span>
                  <span className="tiny mono">
                    {b.bankSyncError
                      ? bankSyncStatusLabel("failed")
                      : b.bankSyncRequestedAt
                        ? `demandée ${formatAgo(b.bankSyncRequestedAt.toISOString())}`
                        : "—"}
                  </span>
                </li>
              ))}
            </ul>
            <p className="tiny soft" style={{ marginTop: 12 }}>
              SYLAS demande la synchro bancaire à Actual toutes les {settings.bankSyncHours || "—"} heures ; les banques limitent à quatre
              accès par jour. <Link href="/reglages/finances#comptes">Dates des accès bancaires</Link>
            </p>
          </Panel>

          <Panel
            id="historique"
            title="Douze derniers mois"
            span={12}
            aside={<span className="tiny">dépensé / prévu · {personalNames.join(", ")}</span>}
          >
            {history.rows.length === 0 ? (
              <Empty>L&apos;historique se remplit à chaque lecture d&apos;Actual : chaque mois y est gardé tel qu&apos;à sa fin.</Empty>
            ) : (
              <BudgetHistoryTable history={history} />
            )}
          </Panel>
        </div>
      )}
      <FicheHost kinds={["valider"]} />
    </div>
  );
}
