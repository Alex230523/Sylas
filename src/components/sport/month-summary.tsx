import { formatMinutes } from "@/components/format";
import { delta, type MonthSummary } from "@/domains/sport/month-summary";

const km = (v: number) => `${v.toLocaleString("fr-BE", { maximumFractionDigits: 1 })} km`;

/**
 * Bilan du mois dans l'Aperçu (refonte du 30/12/2026, lot 5) : six chiffres calculés par SYLAS, chacun
 * avec son écart face au mois d'avant sur le même nombre de jours. Le texte de l'IA, s'il existe, vient
 * en dessous (passé en enfant).
 */
export function MonthSummaryPanel({ month, children }: { month: MonthSummary; children?: React.ReactNode }) {
  const c = month.current;
  const p = month.previous;
  if (c.sessions === 0 && p.sessions === 0) return <p className="soft">Pas encore de séance ce mois-ci ni le mois d&apos;avant.</p>;
  const tiles: [string, string, string][] = [
    ["Séances", String(c.sessions), delta(c.sessions, p.sessions)],
    ["Jours actifs", String(c.activeDays), delta(c.activeDays, p.activeDays)],
    ["Temps", c.minutes ? formatMinutes(c.minutes) : "—", `${delta(Math.round(c.minutes / 6) / 10, Math.round(p.minutes / 6) / 10, 1)} h`],
    ["Salle", `${c.gymSessions} séance${c.gymSessions > 1 ? "s" : ""}`, delta(c.gymSessions, p.gymSessions)],
    ["Course", c.runs ? `${km(c.runKm)} en ${c.runs} sortie${c.runs > 1 ? "s" : ""}` : "—", `${delta(c.runKm, p.runKm, 1)} km`],
    ["Plus longue sortie", c.longestRunKm ? km(c.longestRunKm) : "—", p.longestRunKm ? `${km(p.longestRunKm)} avant` : ""],
  ];
  return (
    <div className="stack">
      <dl className="sport-overview">
        {tiles.map(([label, value, note]) => (
          <div key={label} className="sport-overview-tile">
            <dt className="tiny muted">{label}</dt>
            <dd>
              <b>{value}</b>
              {note && <span className="tiny muted"> · {note}</span>}
            </dd>
          </div>
        ))}
      </dl>
      <p className="tiny soft" style={{ margin: 0 }}>
        {month.complete
          ? `Mois entier, face à ${month.previousLabel} entier.`
          : `Du 1er à aujourd'hui, face aux mêmes jours de ${month.previousLabel}.`}{" "}
        Séances faites seulement.
      </p>
      {children}
    </div>
  );
}
