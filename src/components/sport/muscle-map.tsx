import { MUSCLES, type Muscle } from "@/domains/sport/exercises";

/**
 * Silhouette face et dos (plan unique 41), dessinée pour SYLAS : des formes
 * simples, pas une planche d'anatomie. Muscles principaux pleins, secondaires
 * hachurés (la différence ne passe pas par la couleur seule), et la même
 * information en texte juste dessous, pour un lecteur d'écran comme pour un
 * coup d'œil.
 */
type Shape =
  | { muscle: Muscle; kind: "ellipse"; cx: number; cy: number; rx: number; ry: number }
  | { muscle: Muscle; kind: "rect"; x: number; y: number; w: number; h: number }
  | { muscle: Muscle; kind: "polygon"; points: string };

const pair = (muscle: Muscle, cx: number, cy: number, rx: number, ry: number): Shape[] => [
  { muscle, kind: "ellipse", cx, cy, rx, ry },
  { muscle, kind: "ellipse", cx: 120 - cx, cy, rx, ry },
];

const FRONT: Shape[] = [
  ...pair("shoulders", 32, 50, 8, 8),
  ...pair("chest", 49, 60, 12, 9),
  ...pair("biceps", 25, 74, 5.5, 14),
  ...pair("forearms", 21, 114, 5, 16),
  { muscle: "abs", kind: "rect", x: 52, y: 72, w: 16, h: 46 },
  ...pair("obliques", 42, 96, 5, 16),
  ...pair("adductors", 57, 152, 3.5, 14),
  ...pair("quads", 47, 170, 9, 26),
  ...pair("calves", 47, 222, 6, 16),
];

const BACK: Shape[] = [
  { muscle: "traps", kind: "polygon", points: "60,40 44,50 60,70 76,50" },
  ...pair("shoulders", 32, 50, 8, 8),
  ...pair("back", 47, 84, 10, 20),
  ...pair("triceps", 25, 74, 5.5, 14),
  ...pair("forearms", 21, 114, 5, 16),
  { muscle: "lower_back", kind: "rect", x: 52, y: 102, w: 16, h: 22 },
  ...pair("glutes", 50, 136, 11, 10),
  ...pair("hamstrings", 47, 174, 9, 24),
  ...pair("calves", 47, 222, 7, 18),
];

/** Le corps, sans muscle : tête, buste, bras, bassin, jambes. */
function Body() {
  return (
    <g className="muscle-body">
      <circle cx={60} cy={20} r={13} />
      <rect x={54} y={31} width={12} height={10} rx={3} />
      <rect x={34} y={40} width={52} height={88} rx={14} />
      <rect x={18} y={44} width={15} height={50} rx={7} />
      <rect x={87} y={44} width={15} height={50} rx={7} />
      <rect x={14} y={94} width={14} height={46} rx={7} />
      <rect x={92} y={94} width={14} height={46} rx={7} />
      <rect x={36} y={120} width={48} height={26} rx={9} />
      <rect x={36} y={140} width={22} height={62} rx={10} />
      <rect x={62} y={140} width={22} height={62} rx={10} />
      <rect x={38} y={200} width={18} height={50} rx={8} />
      <rect x={64} y={200} width={18} height={50} rx={8} />
    </g>
  );
}

function Region({ shape, state }: { shape: Shape; state: "primary" | "secondary" | "off" }) {
  const className = `muscle-region muscle-${state}`;
  if (shape.kind === "ellipse") return <ellipse className={className} cx={shape.cx} cy={shape.cy} rx={shape.rx} ry={shape.ry} />;
  if (shape.kind === "rect") return <rect className={className} x={shape.x} y={shape.y} width={shape.w} height={shape.h} rx={5} />;
  return <polygon className={className} points={shape.points} />;
}

const list = (muscles: readonly Muscle[]) => muscles.map((m) => MUSCLES[m]).join(", ");

export function MuscleMap({ id, primary, secondary }: { id: string; primary: readonly Muscle[]; secondary: readonly Muscle[] }) {
  const secondaryOnly = secondary.filter((m) => !primary.includes(m));
  const state = (m: Muscle) => (primary.includes(m) ? "primary" : secondaryOnly.includes(m) ? "secondary" : "off");
  const pattern = `${id}-hachures`;
  return (
    <figure className="muscle-map">
      <svg viewBox="0 0 250 262" role="img" aria-labelledby={`${id}-texte`} focusable="false">
        <defs>
          <pattern id={pattern} width={5} height={5} patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <rect width={5} height={5} className="muscle-hatch-bg" />
            <line x1={0} y1={0} x2={0} y2={5} className="muscle-hatch-line" />
          </pattern>
        </defs>
        {[
          { label: "Face", shapes: FRONT, x: 0 },
          { label: "Dos", shapes: BACK, x: 130 },
        ].map((view) => (
          <g key={view.label} transform={`translate(${view.x} 0)`} style={{ ["--hatch" as string]: `url(#${pattern})` }}>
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
