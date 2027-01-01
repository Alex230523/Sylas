import type { CSSProperties } from "react";
import Link from "@/components/link";
import { formatDay } from "@/components/format";
import { AddMenu } from "@/components/add-menu";
import { Empty, Panel } from "@/components/hud";
import { paceText } from "@/components/objectives/cards";
import { FinanceAdd, FinanceManual, FinanceRemove, FinanceStatusButton } from "@/components/objectives/finance-forms";
import { formatCents } from "@/domains/finances/format";
import { listAccounts } from "@/domains/finances/overview";
import { listProperties } from "@/domains/finances/properties";
import {
  FINANCE_KIND_IDS,
  FINANCE_KINDS,
  financeCard,
  financeDetail,
  listFinanceGoals,
  type FinanceGoal,
} from "@/domains/objectives/finance";
import { localDate } from "@/lib/time";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Objectifs de finance" };
export const dynamic = "force-dynamic";

/** D'où vient le montant : la phrase sous la barre. */
function sourceLine(goal: FinanceGoal): string {
  if (goal.source === "accounts") return `Lu dans : ${goal.accounts.map((a) => a.name).join(", ")}`;
  if (goal.source === "net_worth") {
    return goal.breakdown
      ? `Comptes ${formatCents(goal.breakdown.accountsCents)} · immobilier ${formatCents(goal.breakdown.estateCents)}`
      : "Calculé depuis les comptes et l'immobilier";
  }
  if (goal.source === "budget")
    return goal.targetCents ? "Dépenses du mois lues dans Actual, plafond fixé ici" : "Dépenses et plafond du mois lus dans Actual";
  return "Montant tenu à la main";
}

/**
 * Objectifs de finance (ADR 0077) : épargne visée, apport pour un achat,
 * patrimoine net cible, budget à tenir. Les montants se lisent dans Finances ;
 * rien n'est recopié.
 */
export default async function FinanceObjectivesPage() {
  await requireOwnerPage();
  const pool = getPool();
  const today = localDate();
  const [goals, accounts, properties] = await Promise.all([listFinanceGoals(pool, today), listAccounts(pool), listProperties(pool)]);
  const current = goals.filter((g) => g.status === "active");
  const past = goals.filter((g) => g.status !== "active");

  const row = (goal: FinanceGoal) => {
    const card = financeCard(goal, today);
    return (
      <li key={goal.id} id={`objectif-${goal.id}`} className="stack" style={{ gap: 6 }}>
        <div className="row" style={{ flexWrap: "wrap" }}>
          <span>
            <strong>{goal.title}</strong>
            <span className="tiny soft"> · {FINANCE_KINDS[goal.kind]}</span>
          </span>
          <span className="mono tiny" data-tone={card.pace === "behind" || card.pace === "late" ? "warning" : undefined}>
            {paceText(card)}
          </span>
        </div>
        {card.percent !== null && (
          <div className="bar" role="img" aria-label={`${goal.title} : ${card.percent} %`}>
            <span style={{ "--value": `${card.percent}%` } as CSSProperties} />
          </div>
        )}
        <p className="tiny soft" style={{ margin: 0 }}>
          {financeDetail(goal)}
          {goal.percent !== null ? ` · ${goal.percent} %` : ""}
          {goal.targetOn ? ` · pour le ${formatDay(goal.targetOn)}` : ""}
          {goal.achievedOn ? ` · atteint le ${formatDay(goal.achievedOn)}` : ""}
        </p>
        {goal.status === "active" && (
          <p className="tiny soft" style={{ margin: 0 }}>
            {sourceLine(goal)}
            {goal.propertyId && (
              <>
                {" "}
                · pour <Link href={`/finances/biens/${goal.propertyId}`}>{goal.propertyName}</Link>
              </>
            )}
          </p>
        )}
        {goal.status === "active" && goal.source === "manual" && (
          <FinanceManual id={goal.id} euros={(goal.manualCents ?? 0) / 100} title={goal.title} />
        )}
        <div className="cluster">
          {goal.status === "active" ? (
            <>
              {goal.kind !== "budget" && <FinanceStatusButton id={goal.id} status="achieved" label="Atteint" title={goal.title} />}
              <FinanceStatusButton id={goal.id} status="abandoned" label="Abandonner" title={goal.title} />
            </>
          ) : (
            <FinanceStatusButton id={goal.id} status="active" label="Rouvrir" title={goal.title} />
          )}
          <FinanceRemove id={goal.id} title={goal.title} />
        </div>
      </li>
    );
  };

  return (
    <div className="stack">
      <div className="row" style={{ alignItems: "flex-end", flexWrap: "wrap" }}>
        <div>
          <h1 className="page-title">Objectifs de finance</h1>
          <p className="page-intro">
            Épargne, apport, patrimoine, budget : ce que tu vises, et où tu en es d&apos;après <Link href="/finances">Finances</Link>.
          </p>
        </div>
        <AddMenu
          entries={[
            {
              id: "ajouter",
              label: "Nouvel objectif",
              title: "Nouvel objectif",
              wide: true,
              content: (
                <>
                  <FinanceAdd
                    kinds={FINANCE_KIND_IDS.map((k) => ({ id: k, label: FINANCE_KINDS[k] }))}
                    accounts={accounts
                      .filter((a) => !a.closed)
                      .map((a) => ({ id: `${a.connectorId}|${a.remoteId}`, label: `${a.budgetName} · ${a.name}` }))}
                    properties={properties.filter((p) => p.stage === "projet").map((p) => ({ id: p.id, label: p.name }))}
                  />
                </>
              ),
            },
          ]}
        />
      </div>
      <div className="g">
        <Panel id="en-cours" title="En cours" aside={<b>{current.length}</b>} span={12}>
          {current.length === 0 ? (
            <Empty>Aucun objectif de finance en cours.</Empty>
          ) : (
            <ul className="list" style={{ gap: 18 }}>
              {current.map(row)}
            </ul>
          )}
        </Panel>
        {past.length > 0 && (
          <Panel id="passes" title="Atteints et abandonnés" aside={<b>{past.length}</b>} span={12}>
            <ul className="list" style={{ gap: 18 }}>
              {past.map(row)}
            </ul>
          </Panel>
        )}
      </div>
    </div>
  );
}
