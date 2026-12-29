import type { CSSProperties } from "react";
import Link from "@/components/link";
import { Empty } from "@/components/hud";
import { PACE_LABELS, type ObjectiveCard } from "@/domains/objectives/format";

const STATUS = { active: "En cours", achieved: "Atteint", abandoned: "Abandonné" } as const;

/** Ce qui se lit à droite d'un objectif : son rythme s'il est en cours et mesuré, sinon son état. */
export function paceText(card: ObjectiveCard): string {
  if (card.status !== "active") return STATUS[card.status];
  return card.paceLabel ?? (card.pace ? PACE_LABELS[card.pace] : STATUS.active);
}

/** Une liste d'objectifs, tous sur le même modèle : titre, origine, rythme, barre, détail. */
export function ObjectiveList({ cards, empty }: { cards: readonly ObjectiveCard[]; empty: string }) {
  if (cards.length === 0) return <Empty>{empty}</Empty>;
  return (
    <ul className="list" style={{ gap: 16 }}>
      {cards.map((card) => (
        <li key={card.id} className="stack" style={{ gap: 6 }} data-objective={card.id}>
          <div className="row" style={{ flexWrap: "wrap" }}>
            <span>
              <Link href={card.href}>{card.title}</Link>
              <span className="tiny soft"> · {card.origin}</span>
            </span>
            <span className="mono tiny" data-tone={card.pace === "behind" || card.pace === "late" ? "warning" : undefined}>
              {paceText(card)}
            </span>
          </div>
          {card.percent !== null && (
            <div className="bar" role="img" aria-label={`${card.title} : ${card.percent} %`}>
              <span style={{ "--value": `${Math.min(100, card.percent)}%` } as CSSProperties} />
            </div>
          )}
          <p className="tiny soft" style={{ margin: 0 }}>
            {card.detail}
            {card.percent !== null ? ` · ${card.percent} %` : ""}
          </p>
        </li>
      ))}
    </ul>
  );
}
