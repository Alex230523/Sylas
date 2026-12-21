import { formatWholeCents, monthLabel, shortMonthLabel, type BudgetHistory, type BudgetHistoryCell } from "@/domains/finances/format";

function Cell({ cell }: { cell: BudgetHistoryCell }) {
  if (!cell) {
    return (
      <td className="num muted">
        <span aria-hidden="true">—</span>
        <span className="sr">pas de photo</span>
      </td>
    );
  }
  return (
    <td className="num" data-over={cell.overspent ? "" : undefined}>
      {formatWholeCents(cell.spentCents)}
      {cell.budgetedCents > 0 && <span className="history-budgeted"> / {formatWholeCents(cell.budgetedCents)}</span>}
      {cell.overspent && <span className="sr"> (dépassé)</span>}
    </td>
  );
}

/**
 * Douze derniers mois du budget, catégorie par catégorie : dépensé / prévu,
 * cases dépassées surlignées (et annoncées aux lecteurs d'écran). Un tableau
 * plutôt qu'un graphique : on y cherche une catégorie et un mois précis.
 */
export function BudgetHistoryTable({ history }: { history: BudgetHistory }) {
  // Douze colonnes défilent sur téléphone : le cadre se prend au clavier (recette du plan unique 45, axe).
  return (
    <div className="table-wrap budget-history" tabIndex={0} role="region" aria-label="Budget des douze derniers mois">
      <table className="table">
        <caption className="sr">Dépensé et prévu par catégorie, des douze derniers mois</caption>
        <thead>
          <tr>
            <th scope="col">Catégorie</th>
            {history.months.map((m) => (
              <th key={m} scope="col" className="num">
                <span aria-hidden="true">{shortMonthLabel(m)}</span>
                <span className="sr">{monthLabel(m)}</span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {history.rows.map((row) => (
            <tr key={row.key}>
              <th scope="row">
                {row.name}
                {row.group && <span className="tiny muted"> · {row.group}</span>}
              </th>
              {row.cells.map((cell, i) => (
                <Cell key={history.months[i]} cell={cell} />
              ))}
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <th scope="row">Total</th>
            {history.totals.map((cell, i) => (
              <Cell key={history.months[i]} cell={cell} />
            ))}
          </tr>
        </tfoot>
      </table>
    </div>
  );
}
