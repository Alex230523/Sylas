import Link from "next/link";
import { Panel } from "../hud";
import { formatCents } from "@/domains/finances/format";
import type { BudgetSummary } from "@/domains/finances/overview";
import type { MonthFlow } from "@/domains/finances/month-flow";

/**
 * Le bloc Finances de la page Aujourd'hui (maquette du 15 décembre) : le solde,
 * ce qui est entré et sorti ce mois-ci, puis les plus grosses dépenses en
 * barres. Les montants sont toujours écrits : la longueur d'une barre ne fait
 * que répéter le chiffre à côté d'elle.
 */
export function FinancesPanel({ budgets, flow, monthName }: { budgets: BudgetSummary[]; flow: MonthFlow; monthName: string }) {
  const broken = budgets.filter((b) => b.status === "needs_auth" || b.status === "error");
  const balance = budgets.filter((b) => !broken.includes(b)).reduce((n, b) => n + Number(b.balanceCents), 0);
  const rest = flow.incomeCents - flow.spentCents;
  const bars = [...flow.categories, ...(flow.otherCents > 0 ? [{ name: "Autres", spentCents: flow.otherCents }] : [])];
  const max = Math.max(1, ...bars.map((c) => c.spentCents));
  const toClassify = budgets.reduce((n, b) => n + b.toClassify, 0);
  return (
    <Panel id="finances" title={`Finances · ${monthName}`} span={12} aside={<Link href="/finances">Tout voir</Link>}>
      <div className="stack" style={{ gap: 16 }}>
        <dl className="money-kpis">
          <div>
            <dt>Solde des comptes</dt>
            <dd className="mono">{formatCents(balance)}</dd>
            <dd className="money-note">
              {budgets.length > 1 ? `${budgets.length - broken.length} budgets` : (budgets[0]?.name ?? "")}
              {broken.length > 0 && <span className="danger"> · {broken.length} en panne</span>}
            </dd>
          </div>
          <div data-tone="ok">
            <dt>Entrées du mois</dt>
            <dd className="mono">+ {formatCents(flow.incomeCents)}</dd>
          </div>
          <div data-tone="warning">
            <dt>Sorties du mois</dt>
            <dd className="mono">− {formatCents(flow.spentCents)}</dd>
          </div>
          <div data-tone="accent">
            <dt>Reste du mois</dt>
            <dd className="mono">
              {rest < 0 ? "− " : ""}
              {formatCents(Math.abs(rest))}
            </dd>
            {toClassify > 0 && (
              <dd className="money-note">
                <Link href="/finances/transactions?vue=a-classer">{toClassify} à classer</Link>
              </dd>
            )}
          </div>
        </dl>
        <div className="stack" style={{ gap: 8 }}>
          <h3 className="group-label">Dépenses par catégorie</h3>
          {bars.length === 0 ? (
            <p className="soft">Aucune dépense ce mois-ci pour l&apos;instant.</p>
          ) : (
            <ul className="spend-bars">
              {bars.map((c) => (
                <li key={c.name}>
                  <span className="spend-name">{c.name}</span>
                  <span className="spend-track" aria-hidden="true">
                    <span style={{ width: `${Math.max(2, Math.round((c.spentCents / max) * 100))}%` }} />
                  </span>
                  <span className="mono spend-amount">{formatCents(c.spentCents)}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </Panel>
  );
}
