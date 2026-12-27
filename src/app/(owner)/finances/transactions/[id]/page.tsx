import Link from "@/components/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { formatDayLong } from "@/components/format";
import { Panel } from "@/components/hud";
import { LinkManager } from "@/components/items/link-manager";
import { SOURCE_LABELS } from "@/components/finances/transaction-table";
import { AdvanceForm, CategoryForm, SuggestionActions, UndoAutoButton } from "@/components/finances/transaction-actions";
import { listContexts } from "@/lib/contexts/contexts";
import { listLinks } from "@/lib/items/links";
import { RELATIONS, RELATION_IDS } from "@/lib/items/relations";
import { formatSignedCents } from "@/domains/finances/format";
import { getTransaction, listCategories } from "@/domains/finances/overview";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Transaction" };

const STATUS_LABELS = { todo: "à faire", in_progress: "en cours", waiting: "en attente", done: "faite", cancelled: "annulée" } as const;

/**
 * Fiche d'une transaction : ce qu'Actual en dit, sa catégorie (choisie par
 * Alex, posée ou proposée par Claude), l'avance à se faire rembourser et ses
 * liens (une transaction liée au voyage qu'elle a payé…).
 */
export default async function TransactionPage({ params }: { params: Promise<{ id: string }> }) {
  await requireOwnerPage();
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const pool = getPool();
  const tx = await getTransaction(pool, id);
  if (!tx) notFound();
  const [categories, contexts, links] = await Promise.all([listCategories(pool, tx.connectorId), listContexts(pool), listLinks(pool, id)]);
  const canClassify = !tx.transfer && !tx.startingBalance && !tx.offBudget;
  const actualHref = tx.publicUrl ? `${tx.publicUrl.replace(/\/+$/, "")}/accounts/${encodeURIComponent(tx.accountId)}` : null;
  const entities = contexts.filter((c) => !c.archived_at && c.id !== tx.contextId);

  return (
    <div className="stack">
      <div>
        <p className="mono tiny muted">
          <Link href="/finances">Finances</Link> / <Link href="/finances/transactions">Transactions</Link>
        </p>
        <h1 className="page-title">{tx.title}</h1>
        <p className="big">{formatSignedCents(tx.amountCents)}</p>
        <p className="tiny soft" style={{ marginTop: 8 }}>
          {formatDayLong(tx.bookedOn)} · {tx.accountName ?? "compte inconnu"} · budget {tx.budgetName}
          {actualHref && (
            <>
              {" · "}
              <a href={actualHref} target="_blank" rel="noreferrer">
                Ouvrir le compte dans Actual
              </a>
            </>
          )}
        </p>
      </div>

      <div className="g">
        <Panel id="categorie" title="Catégorie" span={6}>
          {!canClassify ? (
            <p className="tiny soft">
              {tx.transfer
                ? "Virement entre deux de tes comptes : pas de catégorie, il se règle dans Actual."
                : tx.startingBalance
                  ? "Solde d'ouverture du compte : pas de catégorie."
                  : "Compte hors budget (épargne, placements) : Actual n'y met pas de catégorie."}
            </p>
          ) : (
            <div className="stack">
              {tx.categoryName && (
                <p>
                  {tx.categoryName}
                  {tx.categorySource && (
                    <span className="tiny muted">
                      {" "}
                      · posée {SOURCE_LABELS[tx.categorySource]}
                      {tx.categorySource === "claude" && tx.confidence !== null ? ` (${Math.round(tx.confidence * 100)} % sûr)` : ""}
                    </span>
                  )}
                </p>
              )}
              {tx.pendingWrite && <p className="tiny warn">Choix enregistré, en route vers Actual (dans la minute).</p>}
              {tx.lastWriteProblem === "conflict" && (
                <p className="alert" data-tone="warning">
                  Tu avais changé la catégorie dans Actual entre-temps : c&apos;est celle d&apos;Actual qui est gardée.
                </p>
              )}
              {tx.lastWriteProblem === "failed" && (
                <p className="alert" data-tone="critical">
                  Cette catégorie n&apos;a pas pu être écrite dans Actual après dix essais. Choisis-la à nouveau, ou mets-la dans Actual.
                </p>
              )}
              {tx.suggestionStatus === "proposed" && tx.suggestedCategoryName && (
                <div className="cluster">
                  <span>
                    Claude propose <b>{tx.suggestedCategoryName}</b>
                    {tx.confidence !== null && <span className="tiny muted"> ({Math.round(tx.confidence * 100)} % sûr)</span>}
                  </span>
                  <SuggestionActions itemId={tx.itemId} label={tx.suggestedCategoryName} />
                </div>
              )}
              {tx.suggestionStatus === "failed" && !tx.categoryId && (
                <p className="tiny soft">Claude n&apos;a pas su la classer : à toi.</p>
              )}
              {tx.categorySource === "claude" && tx.suggestionStatus === "applied" && (
                <div className="cluster">
                  <span className="tiny soft">Classée seule par Claude.</span>
                  <UndoAutoButton itemId={tx.itemId} title={tx.title} />
                </div>
              )}
              <CategoryForm itemId={tx.itemId} categories={categories} value={tx.categoryId} title={tx.title} />
            </div>
          )}
        </Panel>

        <Panel id="details" title="Détails" span={6}>
          <ul className="list" style={{ gap: 6 }}>
            <li className="row">
              <span>Libellé de la banque</span>
              <span className="tiny">{tx.importedPayee ?? "—"}</span>
            </li>
            <li className="row">
              <span>Note</span>
              <span className="tiny">{tx.notes ?? "—"}</span>
            </li>
            <li className="row">
              <span>Pièce d&apos;une ventilation</span>
              <span className="tiny">{tx.split ? "oui" : "non"}</span>
            </li>
          </ul>
          <p className="tiny soft" style={{ marginTop: 12 }}>
            Le montant, la date, le compte et la note se changent dans Actual ; SYLAS les relit toutes les 15 minutes.
          </p>
        </Panel>

        {tx.amountCents < 0 && (
          <Panel id="avance" title="Avance à rembourser" span={6}>
            <p className="tiny soft" style={{ marginBottom: 12 }}>
              Payée pour une ASBL ou une société ? Choisis laquelle : une tâche « Se faire rembourser » naît dans son contexte, liée à cette
              transaction.
            </p>
            {tx.advanceTask && (
              <p style={{ marginBottom: 12 }}>
                <Link href={`/taches/${tx.advanceTask.id}`}>{tx.advanceTask.title}</Link>
                <span className="tiny muted">
                  {" "}
                  · {STATUS_LABELS[tx.advanceTask.status as keyof typeof STATUS_LABELS] ?? tx.advanceTask.status}
                </span>
              </p>
            )}
            <AdvanceForm itemId={tx.itemId} contexts={entities.map((c) => ({ id: c.id, label: c.label }))} value={tx.advanceContextId} />
          </Panel>
        )}

        <Panel id="liens" title="Liens" aside={<b>{links.length}</b>} span={tx.amountCents < 0 ? 6 : 12}>
          <LinkManager
            itemId={tx.itemId}
            links={links.map((l) => ({
              linkId: l.linkId,
              label: l.label,
              item: { id: l.item.id, title: l.item.title, kind: l.item.kind, archived: l.item.archived },
            }))}
            relations={RELATION_IDS.filter((r) => r !== "member_of").map((r) => ({ id: r, label: RELATIONS[r].label }))}
          />
        </Panel>
      </div>
    </div>
  );
}
