import { formatDay } from "../format";

/**
 * Les séances des huit dernières semaines, en barres (maquette du 15 décembre,
 * « Santé et sport »). Un graphe d'une seule série : une couleur, le nombre
 * écrit au-dessus de chaque barre, et le même tableau pour un lecteur d'écran.
 */
export function SportWeeks({ weeks }: { weeks: { monday: string; count: number }[] }) {
  const max = Math.max(1, ...weeks.map((w) => w.count));
  const width = 320;
  const height = 96;
  const slot = width / weeks.length;
  const bar = Math.min(26, slot - 10);
  return (
    <figure className="sport-weeks">
      <figcaption className="tiny soft">Séances par semaine, les huit dernières (en foncé : cette semaine)</figcaption>
      <svg viewBox={`0 0 ${width} ${height + 18}`} style={{ width: "100%", maxWidth: 420 }} aria-hidden="true" focusable="false">
        <line x1="0" y1={height} x2={width} y2={height} stroke="var(--border)" />
        {weeks.map((w, i) => {
          const h = w.count === 0 ? 0 : Math.max(4, Math.round((w.count / max) * (height - 18)));
          const x = i * slot + (slot - bar) / 2;
          const last = i === weeks.length - 1;
          return (
            <g key={w.monday}>
              {h > 0 && <rect x={x} y={height - h} width={bar} height={h} rx="4" fill={last ? "var(--accent)" : "var(--accent-line)"} />}
              <text x={x + bar / 2} y={height - h - 4} textAnchor="middle" fontSize="11" fill="var(--text)">
                {w.count}
              </text>
              <text x={x + bar / 2} y={height + 14} textAnchor="middle" fontSize="10" fill="var(--muted)">
                {formatDay(w.monday).replace(/^\w+\.? /, "")}
              </text>
            </g>
          );
        })}
      </svg>
      <table className="sr">
        <caption>Séances faites par semaine</caption>
        <thead>
          <tr>
            <th scope="col">Semaine du</th>
            <th scope="col">Séances</th>
          </tr>
        </thead>
        <tbody>
          {weeks.map((w) => (
            <tr key={w.monday}>
              <td>{formatDay(w.monday)}</td>
              <td>{w.count}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </figure>
  );
}
