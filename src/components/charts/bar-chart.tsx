/**
 * Barres simples (une seule série), dessinées côté serveur : pas de script,
 * une étiquette sous chaque barre, la valeur au-dessus des barres non nulles,
 * et la même chose en tableau, dépliable. Pour des totaux par semaine ou par
 * mois ; une courbe jour par jour, c'est `TrendChart`.
 */
export function BarChart({
  title,
  bars,
  format = (v) => new Intl.NumberFormat("fr-BE", { maximumFractionDigits: 1 }).format(v),
  unitLabel = "Valeur",
}: {
  title: string;
  bars: { label: string; longLabel?: string; value: number }[];
  format?: (v: number) => string;
  unitLabel?: string;
}) {
  const max = Math.max(...bars.map((b) => b.value), 0);
  const total = bars.reduce((n, b) => n + b.value, 0);
  const label = bars.length
    ? `${title} : ${bars.map((b) => `${b.longLabel ?? b.label} ${format(b.value)}`).join(", ")}.`
    : `${title} : rien sur la période.`;
  return (
    <figure className="bar-chart">
      <figcaption className="trend-chart-title">
        <span>{title}</span>
        <span className="mono tiny muted">total : {format(total)}</span>
      </figcaption>
      {/* Des colonnes en HTML plutôt qu'un SVG mis à l'échelle : le texte garde sa taille sur téléphone. */}
      <div className="bar-chart-plot" role="img" aria-label={label}>
        {bars.map((b, i) => (
          <div key={b.label + i} className="bar-chart-col" aria-hidden="true">
            <span className="bar-chart-value">{b.value > 0 ? format(b.value) : ""}</span>
            <span className="bar-chart-bar" style={{ height: `${max > 0 ? (100 * b.value) / max : 0}%` }} />
            <span className="bar-chart-label">{b.label}</span>
          </div>
        ))}
      </div>
      {bars.length > 0 && (
        <details className="trend-table">
          <summary className="tiny">Voir les valeurs</summary>
          <div className="table-wrap" tabIndex={0} role="group" aria-label={`Tableau : ${title}`}>
            <table className="table">
              <caption className="sr">{title}</caption>
              <thead>
                <tr>
                  <th scope="col">Période</th>
                  <th scope="col" className="num">
                    {unitLabel}
                  </th>
                </tr>
              </thead>
              <tbody>
                {bars.map((b, i) => (
                  <tr key={b.label + i}>
                    <td className="tiny">{b.longLabel ?? b.label}</td>
                    <td className="num mono tiny">{format(b.value)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}
    </figure>
  );
}
