import Link from "next/link";
import { Empty, Panel } from "@/components/hud";
import { formatDay } from "@/components/format";
import { LoanReturn } from "@/components/inventory/forms";
import { InventoryTabs } from "@/components/notes/tabs";
import { localDate } from "@/lib/time";
import { loanState, type LoanState } from "@/domains/inventory/format";
import { listLoans, type Loan } from "@/domains/inventory/loans";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Prêts" };

const STATE_LABELS: Record<LoanState, string> = { open: "En cours", due_soon: "Retour bientôt", overdue: "En retard", returned: "Rendu" };

/** Prêts (lot 8) : ce qu'Alex a prêté, ce qu'on lui a prêté, et l'historique. On prête depuis la fiche d'un livre ou d'un objet. */
export default async function LoansPage() {
  await requireOwnerPage();
  const loans = await listLoans(getPool());
  const today = localDate();
  const out = loans.filter((l) => !l.returnedOn && l.direction === "out");
  const borrowed = loans.filter((l) => !l.returnedOn && l.direction === "in");
  const history = loans.filter((l) => l.returnedOn).slice(0, 50);

  const line = (l: Loan) => {
    const state = loanState(l, today);
    return (
      <li key={l.id} className="row">
        {/* Le lien seul sur sa ligne : sans soulignement, il ne doit pas se perdre dans une phrase (WCAG 1.4.1). */}
        <span className="stack" style={{ gap: 2 }}>
          <Link href={`/inventaire/${l.itemKind === "book" ? "livres" : "objets"}/${l.itemId}`}>{l.itemTitle}</Link>
          <span className="tiny soft">
            {l.direction === "out" ? "Chez" : "De"}{" "}
            {l.personId ? <Link href={`/contacts/${l.personId}`}>{l.personName}</Link> : l.personName} · depuis le {formatDay(l.lentOn)}
          </span>
        </span>
        <span className="cluster">
          <span className="mono tiny" data-tone={state === "overdue" ? "critical" : state === "due_soon" ? "warning" : undefined}>
            {STATE_LABELS[state].toUpperCase()}
            {l.dueOn && !l.returnedOn ? ` · ${formatDay(l.dueOn).toUpperCase()}` : ""}
            {l.returnedOn ? ` · ${formatDay(l.returnedOn).toUpperCase()}` : ""}
          </span>
          {!l.returnedOn && <LoanReturn loanId={l.id} label={l.itemTitle} />}
        </span>
      </li>
    );
  };

  return (
    <div className="stack">
      <div>
        <h1 className="page-title">Prêts</h1>
        <p className="page-intro">Avec une date de retour, une tâche te le rappelle ; si la date passe, SYLAS te prévient.</p>
      </div>
      <InventoryTabs current="/inventaire/prets" />
      <div className="g">
        <Panel id="pretes" title="Je l'ai prêté" aside={<b>{out.length}</b>} span={6}>
          {out.length === 0 ? (
            <Empty>Rien de prêté. On prête depuis la fiche d&apos;un livre ou d&apos;un objet.</Empty>
          ) : (
            <ul className="list" style={{ gap: 8 }}>
              {out.map(line)}
            </ul>
          )}
        </Panel>
        <Panel id="empruntes" title="On me l'a prêté" aside={<b>{borrowed.length}</b>} span={6}>
          {borrowed.length === 0 ? (
            <Empty>Rien d&apos;emprunté.</Empty>
          ) : (
            <ul className="list" style={{ gap: 8 }}>
              {borrowed.map(line)}
            </ul>
          )}
        </Panel>
        <Panel id="historique" title="Historique" aside={<b>{history.length}</b>} span={12}>
          {history.length === 0 ? (
            <Empty>Pas encore de prêt rendu.</Empty>
          ) : (
            <ul className="list" style={{ gap: 8 }}>
              {history.map(line)}
            </ul>
          )}
        </Panel>
      </div>
    </div>
  );
}
