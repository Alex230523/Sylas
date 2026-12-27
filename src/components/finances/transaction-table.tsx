import Link from "@/components/link";
import { formatDay } from "@/components/format";
import { formatSignedCents } from "@/domains/finances/format";
import type { CategoryOption, TransactionRow } from "@/domains/finances/overview";
import { CategoryForm, SuggestionActions, UndoAutoButton } from "./transaction-actions";

/**
 * Tableau des transactions (aperçu des finances, liste filtrée, revue) : date,
 * bénéficiaire, catégorie avec le geste qui convient (classer, accepter la
 * proposition de Claude, annuler son classement), montant. Composant serveur ;
 * les gestes sont des composants client.
 */
export const SOURCE_LABELS = { actual: "dans Actual", alex: "par toi", claude: "par Claude" } as const;

function CategoryCell({ row, categories }: { row: TransactionRow; categories: CategoryOption[] }) {
  if (row.transfer) return <span className="tiny muted">Virement entre tes comptes</span>;
  if (row.startingBalance) return <span className="tiny muted">Solde d&apos;ouverture</span>;
  if (row.offBudget) return <span className="tiny muted">Compte hors budget</span>;
  if (row.needsCategory) {
    const proposed = row.suggestionStatus === "proposed" && row.suggestedCategoryName;
    return (
      <div className="stack" style={{ gap: 6 }}>
        {proposed && (
          <div className="cluster" style={{ gap: 6 }}>
            <span className="tiny">
              Claude propose <b>{row.suggestedCategoryName}</b>
              {row.confidence !== null && <span className="muted"> ({Math.round(row.confidence * 100)} %)</span>}
            </span>
            <SuggestionActions itemId={row.itemId} label={row.suggestedCategoryName!} />
          </div>
        )}
        <CategoryForm itemId={row.itemId} categories={categories} value={null} title={row.title} compact />
      </div>
    );
  }
  return (
    <div className="cluster" style={{ gap: 6 }}>
      <span>{row.categoryName ?? "Catégorie inconnue"}</span>
      {row.categorySource && (
        <span className="tiny muted">
          {SOURCE_LABELS[row.categorySource]}
          {row.categorySource === "claude" && row.confidence !== null ? ` · ${Math.round(row.confidence * 100)} %` : ""}
        </span>
      )}
      {row.pendingWrite && <span className="tiny warn">en route vers Actual</span>}
      {row.categorySource === "claude" && row.suggestionStatus === "applied" && <UndoAutoButton itemId={row.itemId} title={row.title} />}
    </div>
  );
}

export function TransactionTable({
  rows,
  categories,
  caption,
  showBudget = false,
}: {
  rows: TransactionRow[];
  /** Catégories de chaque budget (connecteur → catégories). */
  categories: Map<string, CategoryOption[]>;
  caption: string;
  showBudget?: boolean;
}) {
  return (
    <div className="table-wrap">
      <table className="table">
        <caption className="sr">{caption}</caption>
        <thead>
          <tr>
            <th scope="col" className="wide-only">
              Date
            </th>
            <th scope="col">Transaction</th>
            <th scope="col">Catégorie</th>
            <th scope="col" className="num">
              Montant
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.itemId}>
              <td className="mono tiny wide-only">{formatDay(row.bookedOn)}</td>
              <td>
                <Link href={`/finances/transactions/${row.itemId}`}>{row.title}</Link>
                <div className="tiny muted">
                  {/* Sur téléphone, la colonne « Date » est masquée : la date passe ici. */}
                  <span className="narrow-only">{formatDay(row.bookedOn)} · </span>
                  {row.accountName ?? "Compte inconnu"}
                  {showBudget ? ` · ${row.budgetName}` : ""}
                  {row.split ? " · ventilée" : ""}
                  {row.advanceContextLabel ? ` · avance pour ${row.advanceContextLabel}` : ""}
                </div>
              </td>
              <td>
                <CategoryCell row={row} categories={categories.get(row.connectorId) ?? []} />
              </td>
              <td className="num">{formatSignedCents(row.amountCents)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
