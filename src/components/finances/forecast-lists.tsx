import { formatCents, formatSignedCents } from "@/domains/finances/format";
import type { ForecastCard, PlannedMovement } from "@/domains/finances/projection";
import type { Subscription } from "@/domains/finances/subscriptions";
import { formatDay } from "../format";

/** Listes et cartes de la page Finances (plan unique 26, maquette M7). Composants serveur. */

const NATURE: Record<ForecastCard["nature"], string> = { reel: "réel", prevu: "prévu", mixte: "réel + prévu" };

/** Quatre cartes blanches : solde, prévu, entrées, sorties (l'ordre vient de `forecastCards`). */
export function ForecastCards({ cards }: { cards: ForecastCard[] }) {
  return (
    <dl className="fin-cards">
      {cards.map((c) => (
        <div key={c.key} data-key={c.key} data-nature={c.nature}>
          <dt>
            {c.label} <span className="fin-nature">{NATURE[c.nature]}</span>
          </dt>
          <dd className="mono fin-value">
            {c.sign ? `${c.sign} ` : ""}
            {formatCents(c.cents)}
          </dd>
          <dd className="fin-note">{c.note}</dd>
        </div>
      ))}
    </dl>
  );
}

const SOURCE: Record<PlannedMovement["source"], string> = { actual: "Actual", facture: "facture reçue", abonnement: "abonnement estimé" };

/** Les mouvements prévus des 30 prochains jours, datés et signés. */
export function UpcomingList({ movements }: { movements: PlannedMovement[] }) {
  const shown = movements.filter((m) => !m.transfer || m.amountCents !== 0);
  if (!shown.length) return <p className="soft">Rien de prévu dans les 30 prochains jours.</p>;
  return (
    <ul className="fin-upcoming">
      {shown.map((m, i) => (
        <li key={`${m.on}-${i}`}>
          <span className="tiny soft">{formatDay(m.on)}</span>
          <span>
            {m.label}
            <span className="tiny soft"> · {m.transfer ? "virement" : SOURCE[m.source]}</span>
          </span>
          <span className="mono" data-sign={m.amountCents > 0 ? "plus" : "minus"}>
            {formatSignedCents(m.amountCents)}
          </span>
        </li>
      ))}
    </ul>
  );
}

export type CategoryShare = { name: string; spentCents: number; averageCents: number | null };

/** Répartition détaillée des dépenses du mois : toutes les catégories, et l'écart à la moyenne des trois mois d'avant. */
/**
 * `limit` (vue rapide, maquette validée le 24/12) : seulement les plus grosses catégories ; le total et les
 * pourcentages restent ceux de TOUTES les dépenses du mois, et une ligne dit combien de catégories manquent.
 */
export function CategoryBreakdown({
  categories: all,
  plannedCents,
  limit,
}: {
  categories: CategoryShare[];
  plannedCents: number;
  limit?: number;
}) {
  if (!all.length) return <p className="soft">Aucune dépense passée ce mois-ci pour l&apos;instant.</p>;
  const total = all.reduce((n, c) => n + c.spentCents, 0);
  const max = Math.max(1, ...all.map((c) => c.spentCents));
  const categories = limit ? [...all].sort((a, b) => b.spentCents - a.spentCents).slice(0, limit) : all;
  const hidden = all.length - categories.length;
  return (
    <div className="stack" style={{ gap: 10 }}>
      <ul className="spend-bars">
        {categories.map((c) => {
          const delta = c.averageCents && c.averageCents > 0 ? Math.round(((c.spentCents - c.averageCents) / c.averageCents) * 100) : null;
          const over = delta !== null && delta >= 15;
          return (
            <li key={c.name} data-over={over || undefined}>
              <span className="spend-name">{c.name}</span>
              <span className="spend-track" aria-hidden="true">
                <span style={{ width: `${Math.max(2, Math.round((c.spentCents / max) * 100))}%` }} />
              </span>
              <span className="mono spend-amount">
                {formatCents(c.spentCents)}
                <span className="tiny soft"> · {Math.round((c.spentCents / total) * 100)} %</span>
                {over && <span className="tiny fin-warn"> · + {delta} % vs moy. 3 mois</span>}
              </span>
            </li>
          );
        })}
      </ul>
      <p className="tiny soft">
        Dépenses déjà passées, {formatCents(total)} en tout
        {hidden > 0 ? ` ; ${hidden} autre${hidden > 1 ? "s" : ""} catégorie${hidden > 1 ? "s" : ""} dans l'onglet Catégories` : ""}
        {plannedCents ? ` ; ${formatCents(plannedCents)} encore prévus d'ici la fin du mois, pas encore classés` : ""}.
      </p>
    </div>
  );
}

/** L'échéancier des abonnements détectés : prochaine date, montant, coût par mois et par an. */
export function SubscriptionSchedule({ subscriptions }: { subscriptions: Subscription[] }) {
  if (!subscriptions.length) {
    return <p className="soft">Aucun abonnement détecté : il en faut trois paiements réguliers (ou deux par an) au même bénéficiaire.</p>;
  }
  const yearly = subscriptions.reduce((n, s) => n + s.yearlyCents, 0);
  const sorted = [...subscriptions].sort((a, b) => a.nextOn.localeCompare(b.nextOn));
  return (
    <div className="stack" style={{ gap: 10 }}>
      <p>
        <b className="mono">{formatCents(Math.round(yearly / 12))}</b> par mois · <span className="mono">{formatCents(yearly)}</span> par an
      </p>
      <div className="table-wrap" tabIndex={0} role="group" aria-label="Tableau : Abonnements détectés, du plus proche au plus lointain">
        <table className="table">
          <caption className="sr">Abonnements détectés, du plus proche au plus lointain</caption>
          <thead>
            <tr>
              <th scope="col">Abonnement</th>
              <th scope="col">Prochain</th>
              <th scope="col">Rythme</th>
              <th scope="col" className="num">
                Montant
              </th>
            </tr>
          </thead>
          <tbody>
            {sorted.map((s) => (
              <tr key={`${s.label}-${s.nextOn}`}>
                <th scope="row">
                  {s.label}
                  {s.categoryName && <span className="tiny soft"> · {s.categoryName}</span>}
                </th>
                <td>{formatDay(s.nextOn)}</td>
                <td>
                  {s.cadence} · {s.payments} paiements vus
                </td>
                <td className="mono num">{formatCents(s.amountCents)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="tiny soft">
        Détectés d&apos;après tes paiements, montant stable à 15 % près ; aucun n&apos;est confirmé à la main pour l&apos;instant.
      </p>
    </div>
  );
}
