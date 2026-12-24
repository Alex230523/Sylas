import { LINE_KINDS, NETWORKS, NETWORK_IDS, PART_KINDS, type Network, type PartGroup, type PartKind } from "./plan-format";
import { footprint, terrainOutline, type Point, type Terrain } from "./plan-geometry";
import type { LineKind } from "./plan-format";

/**
 * L'aperçu du plan sur la vue d'ensemble du Homestead : le terrain vu du ciel, l'emprise de chaque partie
 * posée dessus et le tracé des réseaux. Un dessin à plat, calculé sans base ni navigateur : le vrai plan en
 * volume reste la page « Plan 3D ».
 */
export type PreviewPart = { id: string; name: string; group: PartGroup; points: string };
export type PreviewLine = { id: string; network: Network; color: string; dash: string | null; width: number; points: string };

export type PlanPreview = {
  /** « minX minY largeur hauteur », en mètres, avec une marge autour du terrain. */
  viewBox: string;
  terrain: string;
  parts: PreviewPart[];
  lines: PreviewLine[];
  /** Nombre de tracés par réseau (les calques de la page Plan 3D). */
  networks: Record<Network, number>;
  /** Une phrase pour qui ne voit pas le dessin. */
  summary: string;
};

const round = (n: number) => Math.round(n * 10) / 10;
const path = (points: readonly Point[]) => points.map(([x, y]) => `${round(x)},${round(y)}`).join(" ");

export function planPreview(input: {
  terrain: Terrain;
  parts: readonly {
    id: string;
    name: string;
    kind: PartKind;
    parentId: string | null;
    archived: boolean;
    x: number;
    y: number;
    w: number;
    d: number;
    rotation: number;
  }[];
  lines: readonly { id: string; network: Network; kind: LineKind; points: Point[] }[];
}): PlanPreview {
  const outline = terrainOutline(input.terrain);
  // Ce qui est posé sur le terrain : une pièce ou un meuble à l'intérieur d'un bâtiment ne se voit pas du ciel.
  const top = input.parts.filter((p) => !p.archived && p.parentId === null);
  const shapes = top.map((p) => ({ part: p, corners: footprint(p) }));
  const all: Point[] = [...outline, ...shapes.flatMap((s) => s.corners), ...input.lines.flatMap((l) => l.points)];
  const xs = all.map((p) => p[0]);
  const ys = all.map((p) => p[1]);
  const minX = Math.min(...xs);
  const minY = Math.min(...ys);
  const width = Math.max(Math.max(...xs) - minX, 1);
  const height = Math.max(Math.max(...ys) - minY, 1);
  const margin = Math.max(width, height) * 0.04;
  const networks = Object.fromEntries(NETWORK_IDS.map((n) => [n, input.lines.filter((l) => l.network === n).length])) as Record<
    Network,
    number
  >;
  const drawn = NETWORK_IDS.filter((n) => networks[n] > 0).map((n) => `${NETWORKS[n].label.toLowerCase()} (${networks[n]})`);
  return {
    viewBox: `${round(minX - margin)} ${round(minY - margin)} ${round(width + 2 * margin)} ${round(height + 2 * margin)}`,
    terrain: path(outline),
    // Les plus grandes emprises d'abord : une petite partie posée sur une grande reste visible.
    parts: shapes
      .sort((a, b) => b.part.w * b.part.d - a.part.w * a.part.d)
      .map((s) => ({ id: s.part.id, name: s.part.name, group: PART_KINDS[s.part.kind].group, points: path(s.corners) })),
    lines: input.lines.map((l) => {
      const kind = LINE_KINDS[l.kind];
      return {
        id: l.id,
        network: l.network,
        color: kind.color,
        dash: kind.dash ? kind.dash.join(" ") : null,
        width: kind.width,
        points: path(l.points),
      };
    }),
    networks,
    summary:
      top.length === 0
        ? "Plan vu du ciel : rien n'est encore posé sur le terrain."
        : `Plan vu du ciel : ${top.length} partie${top.length > 1 ? "s" : ""} sur le terrain (${top
            .slice(0, 6)
            .map((p) => p.name)
            .join(
              ", ",
            )}${top.length > 6 ? "…" : ""})${drawn.length ? ` ; réseaux tracés : ${drawn.join(", ")}` : " ; aucun réseau tracé"}.`,
  };
}
