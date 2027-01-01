import Link from "@/components/link";
import { formatDay } from "@/components/format";
import { ContextChip, Empty, Panel, LinkButton } from "@/components/hud";
import { TransactionTable } from "@/components/finances/transaction-table";
import { localDate } from "@/lib/time";
import { addMonths, formatCents, formatSignedCents, monthLabel } from "@/domains/finances/format";
import { listCategories, monthReview } from "@/domains/finances/overview";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Revue des finances" };

/**
 * Revue du mois (20 minutes, tâche du début de mois) : rentrées et dépenses
 * de chaque budget, ce que Claude a classé seul (à vérifier, annulable), les
 * dépassements, les abonnements détectés. Par défaut, le mois écoulé pendant
 * la première semaine, sinon le mois en cours.
 */
export default async function FinanceReviewPage({ searchParams }: { searchParams: Promise<{ mois?: string }> }) {
  await requireOwnerPage();
  const { mois } = await searchParams;
  const pool = getPool();
  const today = localDate();
  const current = `${today.slice(0, 7)}-01`;
  const fallback = Number(today.slice(8, 10)) <= 7 ? addMonths(current, -1) : current;
  const month = mois && /^\d{4}-(0[1-9]|1[0-2])$/.test(mois) && `${mois}-01` <= current ? `${mois}-01` : fallback;
  const reviews = await monthReview(pool, month, today);
  const categories = new Map(
    await Promise.all(reviews.map(async (r) => [r.budget.connectorId, await listCategories(pool, r.budget.connectorId)] as const)),
  );
  const previous = addMonths(month, -1);
  const next = addMonths(month, 1);
  const budgetKnown = month === current || month === addMonths(current, -1);

  return (
    <div className="stack">
      <div className="row" style={{ alignItems: "flex-end", flexWrap: "wrap" }}>
        <div>
          <p className="mono tiny muted">
            <Link href="/finances">Finances</Link> / revue
          </p>
          <h1 className="page-title">Revue de {monthLabel(month)}</h1>
          <p className="page-intro">
            Vingt minutes : vérifier ce que Claude a classé seul, regarder les dépassements et les abonnements, puis classer ce qui reste.
          </p>
        </div>
        <nav className="cluster" aria-label="Mois">
          <LinkButton href={`/finances/revue?mois=${previous.slice(0, 7)}`} icon="back">
            {monthLabel(previous)}
          </LinkButton>
          {next <= current && (
            <LinkButton href={`/finances/revue?mois=${next.slice(0, 7)}`} icon="next">
              {monthLabel(next)}
            </LinkButton>
          )}
        </nav>
      </div>

      {reviews.length === 0 && (
        <Empty>
          Aucun budget suivi : <Link href="/reglages/finances">brancher Actual</Link>.
        </Empty>
      )}

      {reviews.map((review) => {
        const b = review.budget;
        const id = b.connectorId;
        return (
          <section key={id} className="stack" aria-labelledby={`budget-${id}`}>
            <h2 id={`budget-${id}`} className="cluster" style={{ fontSize: 18, gap: 8 }}>
              {b.name}
              {b.contextLabel && <ContextChip label={b.contextLabel} color={b.contextColor} />}
            </h2>
            <div className="g">
              <Panel id={`soldes-${id}`} title="Le mois" span={4}>
                <ul className="list" style={{ gap: 6 }}>
                  <li className="row">
                    <span>Rentrées</span>
                    <span className="mono">{formatSignedCents(review.incomeCents)}</span>
                  </li>
                  <li className="row">
                    <span>Dépenses</span>
                    <span className="mono">{formatCents(review.expenseCents)}</span>
                  </li>
                  <li className="row">
                    <span>Solde du mois</span>
                    <b className="mono">{formatSignedCents(review.incomeCents + review.expenseCents)}</b>
                  </li>
                </ul>
                <p className="tiny soft" style={{ marginTop: 12 }}>
                  Hors virements entre tes comptes et comptes hors budget.{" "}
                  {b.toClassify > 0 && <Link href={`/finances/transactions?budget=${id}&vue=a-classer`}>{b.toClassify} à classer</Link>}
                </p>
              </Panel>

              <Panel id={`depassements-${id}`} title="Dépassements" span={4} aside={<b>{review.overspent.length}</b>}>
                {!budgetKnown ? (
                  <Empty>SYLAS ne garde le budget d&apos;Actual que pour le mois en cours et le précédent : voir dans Actual.</Empty>
                ) : review.overspent.length === 0 ? (
                  <Empty>Aucune catégorie dépassée.</Empty>
                ) : (
                  <ul className="list" style={{ gap: 6 }}>
                    {review.overspent.map((l) => (
                      <li key={l.categoryId} className="row">
                        <span>
                          {l.group} › {l.name}
                        </span>
                        <span className="mono" data-tone="warning">
                          {formatCents(l.balanceCents)}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </Panel>

              <Panel id={`abonnements-${id}`} title="Paiements réguliers" span={4} aside={<b>{review.subscriptions.length}</b>}>
                {review.subscriptions.length === 0 ? (
                  <Empty>Aucun paiement régulier repéré sur les 13 derniers mois.</Empty>
                ) : (
                  <ul className="list" style={{ gap: 8 }}>
                    {review.subscriptions.map((s) => (
                      <li key={s.label} className="stack" style={{ gap: 2 }}>
                        <div className="row">
                          <span>{s.label}</span>
                          <span className="mono">{formatCents(s.amountCents)}</span>
                        </div>
                        <span className="tiny muted">
                          {s.cadence} · {formatCents(s.yearlyCents)} par an · prochain vers le {formatDay(s.nextOn)}
                          {s.nextOn < today ? " (en retard ?)" : ""}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </Panel>

              <Panel id={`claude-${id}`} title="Classées seules par Claude" span={12} aside={<b>{review.autoApplied.length}</b>}>
                {review.autoApplied.length === 0 ? (
                  <Empty>Rien ce mois-ci.</Empty>
                ) : (
                  <TransactionTable rows={review.autoApplied} categories={categories} caption={`Classées seules par Claude, ${b.name}`} />
                )}
              </Panel>
            </div>
          </section>
        );
      })}
    </div>
  );
}
