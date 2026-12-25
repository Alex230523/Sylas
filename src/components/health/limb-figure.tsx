import { SEGMENT_LABELS, type LimbCell } from "@/domains/health/catalog";

/**
 * Une silhouette schématique pour une mesure par membre : cinq zones (deux
 * bras, deux jambes, le tronc), chacune avec sa dernière valeur. Rendue par le
 * serveur, sans script. C'est un repère visuel : le tableau « Par membre »
 * reste la lecture complète (avec les jours), et la description de l'image
 * redit toutes les valeurs.
 *
 * Vue de face : le bras GAUCHE de la personne est à DROITE de l'image, comme
 * sur l'écran d'une balance ; chaque zone porte son nom pour lever le doute.
 * Aucune couleur ne code une valeur : pas de « bon » ni de « mauvais » côté.
 */
type Limb = "left_arm" | "right_arm" | "left_leg" | "right_leg" | "trunk";

const ZONES: { limb: Limb; x: number; y: number; width: number; height: number; short: string }[] = [
  { limb: "right_arm", x: 8, y: 62, width: 62, height: 96, short: "Bras D" },
  { limb: "trunk", x: 78, y: 62, width: 84, height: 96, short: "Tronc" },
  { limb: "left_arm", x: 170, y: 62, width: 62, height: 96, short: "Bras G" },
  { limb: "right_leg", x: 46, y: 166, width: 70, height: 96, short: "Jambe D" },
  { limb: "left_leg", x: 124, y: 166, width: 70, height: 96, short: "Jambe G" },
];

export function LimbFigure({
  title,
  cells,
  format,
}: {
  title: string;
  cells: Record<Limb, LimbCell | null>;
  /** Écrit une valeur avec son unité (« 3,4 kg »). */
  format: (value: number) => string;
}) {
  const label = `${title}, par membre : ${ZONES.map((z) => `${SEGMENT_LABELS[z.limb].toLowerCase()} ${cells[z.limb] ? format(cells[z.limb]!.value) : "pas de valeur"}`).join(", ")}.`;
  return (
    <figure className="limb-figure">
      <figcaption className="tiny soft">{title}</figcaption>
      <svg viewBox="0 0 240 270" width="100%" role="img" aria-label={label}>
        <circle className="limb-zone" cx={120} cy={30} r={22} />
        {ZONES.map((z) => (
          <g key={z.limb}>
            <rect className="limb-zone" x={z.x} y={z.y} width={z.width} height={z.height} rx={10} />
            <text className="limb-name" x={z.x + z.width / 2} y={z.y + 22} textAnchor="middle">
              {z.short}
            </text>
            <text className="limb-value" x={z.x + z.width / 2} y={z.y + z.height / 2 + 12} textAnchor="middle">
              {cells[z.limb] ? format(cells[z.limb]!.value) : "—"}
            </text>
          </g>
        ))}
      </svg>
    </figure>
  );
}
