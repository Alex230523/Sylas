import { MUSCLES, type Muscle } from "@/domains/sport/exercises";

/**
 * Silhouette face et dos, redessinée le 30/12/2026 (demande d'Alex) : un corps aux épaules larges et à
 * la taille marquée, des muscles aux formes arrondies. Toujours pas une planche d'anatomie. Muscles
 * principaux pleins, secondaires en contour seul (la différence ne passe pas par la couleur seule), et
 * la même information en texte juste dessous, pour un lecteur d'écran comme pour un coup d'œil.
 */
type Shape = { muscle: Muscle; d: string };

/** Le même tracé des deux côtés du corps (axe x = 60). */
const pair = (muscle: Muscle, d: string): Shape[] => [
  { muscle, d },
  { muscle, d: `mirror:${d}` },
];
const ellipse = (cx: number, cy: number, rx: number, ry: number) =>
  `M${cx - rx} ${cy}a${rx} ${ry} 0 1 0 ${rx * 2} 0a${rx} ${ry} 0 1 0 ${-rx * 2} 0Z`;
const pill = (x: number, y: number, w: number, h: number) => {
  const r = w / 2;
  return `M${x} ${y + r}a${r} ${r} 0 0 1 ${w} 0v${h - w}a${r} ${r} 0 0 1 ${-w} 0Z`;
};

const FRONT: Shape[] = [
  ...pair("shoulders", ellipse(31, 56, 10, 9)),
  ...pair("chest", "M40 54Q50 50 59 54L59 72Q48 78 40 70Z"),
  ...pair("biceps", pill(22, 66, 13, 36)),
  ...pair("forearms", pill(18, 104, 12, 38)),
  { muscle: "abs", d: "M51 84a6 6 0 0 1 6-6h6a6 6 0 0 1 6 6v22a6 6 0 0 1-6 6h-6a6 6 0 0 1-6-6Z" },
  ...pair("obliques", "M41 76Q46 82 48 110L42 108Z"),
  ...pair("adductors", "M56 134Q59 150 58 168L53 150Z"),
  ...pair("quads", pill(39, 132, 15, 62)),
  ...pair("calves", pill(41, 198, 15, 48)),
];

const BACK: Shape[] = [
  { muscle: "traps", d: "M60 46L74 60L60 78L46 60Z" },
  ...pair("shoulders", ellipse(31, 56, 10, 9)),
  ...pair("back", "M40 64Q52 70 58 82L56 100Q46 100 42 92Z"),
  ...pair("triceps", pill(22, 66, 13, 36)),
  ...pair("forearms", pill(18, 104, 12, 38)),
  { muscle: "lower_back", d: "M52 100h16v14h-16Z" },
  ...pair("glutes", ellipse(49, 124, 11, 10)),
  ...pair("hamstrings", pill(39, 136, 19, 58)),
  ...pair("calves", pill(41, 198, 15, 48)),
];

/** Le corps, sans muscle : tête, cou, buste, avant-bras, bassin, jambes. */
function Body() {
  return (
    <g className="muscle-body">
      <circle cx={60} cy={22} r={14} />
      <rect x={54} y={34} width={12} height={11} rx={4} />
      <path d="M36 48Q60 40 84 48L80 112Q60 120 40 112Z" />
      <path d={pill(20, 60, 17, 46)} />
      <path d={pill(83, 60, 17, 46)} />
      <path d={pill(16, 100, 16, 46)} />
      <path d={pill(88, 100, 16, 46)} />
      <path d="M40 114Q60 124 80 114L82 130Q60 138 38 130Z" />
      <path d={pill(38, 130, 21, 68)} />
      <path d={pill(61, 130, 21, 68)} />
      <path d={pill(40, 196, 17, 54)} />
      <path d={pill(63, 196, 17, 54)} />
    </g>
  );
}

function Region({ shape, state }: { shape: Shape; state: "primary" | "secondary" | "off" }) {
  const mirrored = shape.d.startsWith("mirror:");
  return (
    <path
      className={`muscle-region muscle-${state}`}
      d={mirrored ? shape.d.slice(7) : shape.d}
      transform={mirrored ? "translate(120 0) scale(-1 1)" : undefined}
    />
  );
}

const list = (muscles: readonly Muscle[]) => muscles.map((m) => MUSCLES[m]).join(", ");

export function MuscleMap({ id, primary, secondary }: { id: string; primary: readonly Muscle[]; secondary: readonly Muscle[] }) {
  const secondaryOnly = secondary.filter((m) => !primary.includes(m));
  const state = (m: Muscle) => (primary.includes(m) ? "primary" : secondaryOnly.includes(m) ? "secondary" : "off");
  return (
    <figure className="muscle-map">
      <svg viewBox="0 0 250 262" role="img" aria-labelledby={`${id}-texte`} focusable="false">
        {[
          { label: "Face", shapes: FRONT, x: 0 },
          { label: "Dos", shapes: BACK, x: 130 },
        ].map((view) => (
          <g key={view.label} transform={`translate(${view.x} 0)`}>
            <Body />
            {view.shapes.map((shape, i) => (
              <Region key={i} shape={shape} state={state(shape.muscle)} />
            ))}
            <text x={60} y={260} textAnchor="middle" className="muscle-view-label">
              {view.label}
            </text>
          </g>
        ))}
      </svg>
      <figcaption id={`${id}-texte`} className="tiny">
        {primary.length ? (
          <>
            <span className="muscle-key muscle-key-primary" aria-hidden="true" /> Principaux : {list(primary)}
          </>
        ) : (
          "Aucun muscle principal connu"
        )}
        {secondaryOnly.length > 0 && (
          <>
            {" · "}
            <span className="muscle-key muscle-key-secondary" aria-hidden="true" /> secondaires : {list(secondaryOnly)}
          </>
        )}
      </figcaption>
    </figure>
  );
}
