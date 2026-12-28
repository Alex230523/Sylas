import Link from "@/components/link";
import { Empty } from "@/components/hud";
import { TransactionTable } from "@/components/finances/transaction-table";
import { listAccounts, listBudgets, listCategories, listTransactions, TRANSACTION_VIEWS } from "@/domains/finances/overview";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";
import { ScrollTabs } from "@/components/scroll-tabs";

export const metadata = { title: "Transactions" };

type Search = { budget?: string; compte?: string; mois?: string; vue?: string; q?: string; page?: string };

const VIEW_LABELS: Record<(typeof TRANSACTION_VIEWS)[number], string> = {
  toutes: "Toutes",
  "a-classer": "À classer",
  claude: "Classées seules par Claude",
  avances: "Avances à rembourser",
};

function hrefWith(current: Search, change: Partial<Search>): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries({ ...current, ...change })) if (value) params.set(key, value);
  const query = params.toString();
  return query ? `/finances/transactions?${query}` : "/finances/transactions";
}

/**
 * Toutes les transactions des budgets suivis, filtrables (budget, compte,
 * mois, à classer, classées par Claude, avances) ; la catégorie se choisit
 * dans la ligne. Les paramètres d'adresse invalides retombent sur le défaut.
 */
export default async function TransactionsPage({ searchParams }: { searchParams: Promise<Search> }) {
  await requireOwnerPage();
  const search = await searchParams;
  const pool = getPool();
  const [budgets, accounts, result] = await Promise.all([
    listBudgets(pool),
    listAccounts(pool, search.budget || undefined),
    listTransactions(pool, {
      budget: search.budget || undefined,
      account: search.compte || undefined,
      month: search.mois || undefined,
      view: search.vue,
      q: search.q || undefined,
      page: search.page,
    }),
  ]);
  const categories = new Map(
    await Promise.all(budgets.map(async (b) => [b.connectorId, await listCategories(pool, b.connectorId)] as const)),
  );
  const view = TRANSACTION_VIEWS.find((v) => v === search.vue) ?? "toutes";
  const filtered = Object.entries(search).some(([key, value]) => key !== "page" && Boolean(value));

  return (
    <div className="stack">
      <div>
        <p className="mono tiny muted">
          <Link href="/finances">Finances</Link> / transactions
        </p>
        <h1 className="page-title">Transactions</h1>
        <p className="page-intro">
          Lues dans Actual toutes les 15 minutes. Une catégorie choisie ici part vers Actual dans la minute ; si tu l&apos;as changée dans
          Actual entre-temps, c&apos;est Actual qui gagne.
        </p>
      </div>

      <ScrollTabs label="Vues">
        {TRANSACTION_VIEWS.map((v) => (
          <Link
            key={v}
            href={hrefWith({ ...search, page: undefined }, { vue: v === "toutes" ? undefined : v })}
            aria-current={v === view ? "page" : undefined}
          >
            {VIEW_LABELS[v]}
          </Link>
        ))}
      </ScrollTabs>

      <form className="cluster" style={{ alignItems: "flex-end" }} role="search" aria-label="Filtrer les transactions">
        {search.vue && <input type="hidden" name="vue" value={search.vue} />}
        <label className="field" style={{ flex: "1 1 200px" }}>
          <span>Rechercher</span>
          <input className="input" type="search" name="q" defaultValue={search.q ?? ""} placeholder="Bénéficiaire, libellé, note" />
        </label>
        {budgets.length > 1 && (
          <label className="field">
            <span>Budget</span>
            <select className="select" name="budget" defaultValue={search.budget ?? ""}>
              <option value="">Tous</option>
              {budgets.map((b) => (
                <option key={b.connectorId} value={b.connectorId}>
                  {b.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="field">
          <span>Compte</span>
          <select className="select" name="compte" defaultValue={search.compte ?? ""}>
            <option value="">Tous</option>
            {accounts
              .filter((a) => !a.closed)
              .map((a) => (
                <option key={`${a.connectorId}-${a.remoteId}`} value={a.remoteId}>
                  {a.name}
                  {budgets.length > 1 ? ` (${a.budgetName})` : ""}
                </option>
              ))}
          </select>
        </label>
        <label className="field">
          <span>Mois</span>
          <input className="input" type="month" name="mois" defaultValue={search.mois ?? ""} />
        </label>
        <button type="submit" className="btn">
          Filtrer
        </button>
        {filtered && (
          <Link className="lnk" href="/finances/transactions">
            Tout voir
          </Link>
        )}
      </form>

      <section className="panel" aria-labelledby="liste">
        <h2 id="liste" className="lbl">
          <span>{VIEW_LABELS[view]}</span>
          <span>{result.total}</span>
        </h2>
        {result.rows.length === 0 ? (
          <Empty>
            {budgets.length === 0 ? (
              <>
                Aucun budget suivi : <Link href="/reglages/finances">brancher Actual</Link>.
              </>
            ) : filtered ? (
              "Aucune transaction pour ces filtres."
            ) : (
              "Aucune transaction pour l'instant."
            )}
          </Empty>
        ) : (
          <TransactionTable rows={result.rows} categories={categories} caption={VIEW_LABELS[view]} showBudget={budgets.length > 1} />
        )}
        {result.pages > 1 && (
          <nav className="cluster" aria-label="Pages" style={{ marginTop: 12 }}>
            {result.page > 1 && (
              <Link className="lnk" href={hrefWith(search, { page: String(result.page - 1) })}>
                ← Plus récentes
              </Link>
            )}
            <span className="tiny mono muted">
              Page {result.page} / {result.pages}
            </span>
            {result.page < result.pages && (
              <Link className="lnk" href={hrefWith(search, { page: String(result.page + 1) })}>
                Plus anciennes →
              </Link>
            )}
          </nav>
        )}
      </section>
    </div>
  );
}
