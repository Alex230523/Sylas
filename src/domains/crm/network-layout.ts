import type { Level } from "./network-proximity";

/**
 * Communication V7, étape 09B (C10) : la géométrie de « Mon réseau », sans base. Alex au centre ; chaque personne
 * sur la couronne de sa proximité, dans le secteur de son groupe privilégié (les membres d'un groupe sont
 * rapprochés par l'angle, jamais par la distance au centre). Le placement est déterministe : revenir sur la carte
 * retrouve les mêmes positions.
 */

export const RING_RADIUS: Record<Level, number> = { 1: 120, 2: 195, 3: 270, 4: 345, 5: 420 };
export const VIEW_SIZE = 1000;

/** Au-delà, une bulle sortirait de la carte. Même limite que la base. */
export const MAP_LIMIT = 480;
export type Point = { x: number; y: number };

/** Une place à l'écran, tenue dans la carte et hors du portrait d'Alex. */
export function boundedPlace(p: Point): Point {
  const clamp = (n: number) => Math.min(MAP_LIMIT, Math.max(-MAP_LIMIT, n));
  const [x, y] = [clamp(p.x), clamp(p.y)];
  const distance = Math.hypot(x, y);
  if (distance >= 60) return { x: round(x), y: round(y) };
  const angle = distance === 0 ? -Math.PI / 2 : Math.atan2(y, x);
  return { x: round(60 * Math.cos(angle)), y: round(60 * Math.sin(angle)) };
}

/** La couronne la plus proche d'un point : celle que vise un dépôt. */
export function ringAt(p: Point): Level {
  const distance = Math.hypot(p.x, p.y);
  return ([1, 2, 3, 4, 5] as Level[]).reduce((best, level) =>
    Math.abs(RING_RADIUS[level] - distance) < Math.abs(RING_RADIUS[best] - distance) ? level : best,
  );
}

export type LayoutInput = { id: string; level: Level; group: string; name: string };
export type Placed = { id: string; x: number; y: number; angle: number };
export type Sector = { group: string; start: number; end: number; inner: number; outer: number; count: number };

const TAU = Math.PI * 2;
const GAP = 0.035;

/**
 * Secteurs proportionnels au nombre de personnes (au moins deux places, pour qu'un petit groupe reste lisible),
 * dans l'ordre des groupes ; personnes réparties par couronne dans leur secteur, les plus proches d'abord.
 */
export function layoutNetwork(nodes: readonly LayoutInput[], groupOrder: readonly string[]): { placed: Placed[]; sectors: Sector[] } {
  const byGroup = new Map<string, LayoutInput[]>();
  for (const n of nodes) byGroup.set(n.group, [...(byGroup.get(n.group) ?? []), n]);
  const groups = [...byGroup.keys()].sort((a, b) => groupOrder.indexOf(a) - groupOrder.indexOf(b) || a.localeCompare(b));
  const weight = (g: string) => Math.max(2, byGroup.get(g)!.length);
  const total = groups.reduce((n, g) => n + weight(g), 0);
  const placed: Placed[] = [];
  const sectors: Sector[] = [];
  let cursor = -Math.PI / 2;
  for (const group of groups) {
    const span = groups.length === 1 ? TAU : (TAU * weight(group)) / total;
    const start = cursor + GAP / 2;
    const end = cursor + span - GAP / 2;
    cursor += span;
    const members = byGroup.get(group)!;
    const byLevel = new Map<Level, LayoutInput[]>();
    for (const m of members) byLevel.set(m.level, [...(byLevel.get(m.level) ?? []), m]);
    for (const [level, list] of byLevel) {
      list.sort((a, b) => a.name.localeCompare(b.name, "fr") || a.id.localeCompare(b.id));
      const radius = RING_RADIUS[level];
      // Place disponible sur l'arc : au-delà, on alterne légèrement en dedans et en dehors de la couronne.
      const arc = (end - start) * radius;
      const perRow = Math.max(1, Math.floor(arc / 44));
      list.forEach((m, i) => {
        const row = Math.floor(i / perRow);
        const indexInRow = i % perRow;
        const inRow = Math.min(perRow, list.length - row * perRow);
        const angle = start + ((indexInRow + 0.5) / inRow) * (end - start);
        const r = radius + (row === 0 ? 0 : (row % 2 === 1 ? -1 : 1) * Math.ceil(row / 2) * 22);
        placed.push({ id: m.id, angle, x: round(r * Math.cos(angle)), y: round(r * Math.sin(angle)) });
      });
    }
    const levels = members.map((m) => RING_RADIUS[m.level]);
    sectors.push({
      group,
      start,
      end,
      inner: Math.max(60, Math.min(...levels) - 34),
      outer: Math.max(...levels) + 34,
      count: members.length,
    });
  }
  return { placed, sectors };
}

const round = (n: number) => Math.round(n * 10) / 10;

/** Le contour d'un secteur de couronne (zone translucide d'un groupe), en coordonnées centrées sur Alex. */
export function sectorPath(s: Pick<Sector, "start" | "end" | "inner" | "outer">): string {
  const p = (r: number, a: number) => `${round(r * Math.cos(a))} ${round(r * Math.sin(a))}`;
  const large = s.end - s.start > Math.PI ? 1 : 0;
  if (s.end - s.start >= TAU - 0.1) {
    // Un seul groupe : un anneau complet.
    return `M ${s.outer} 0 A ${s.outer} ${s.outer} 0 1 1 ${-s.outer} 0 A ${s.outer} ${s.outer} 0 1 1 ${s.outer} 0 Z M ${s.inner} 0 A ${s.inner} ${s.inner} 0 1 0 ${-s.inner} 0 A ${s.inner} ${s.inner} 0 1 0 ${s.inner} 0 Z`;
  }
  return [
    `M ${p(s.inner, s.start)}`,
    `L ${p(s.outer, s.start)}`,
    `A ${s.outer} ${s.outer} 0 ${large} 1 ${p(s.outer, s.end)}`,
    `L ${p(s.inner, s.end)}`,
    `A ${s.inner} ${s.inner} 0 ${large} 0 ${p(s.inner, s.start)}`,
    "Z",
  ].join(" ");
}

/**
 * Autour d'un nœud déjà placé (vue d'une fiche) : les relations ajoutées sur demande se posent en éventail vers
 * l'extérieur, sans déplacer ce qui est déjà là.
 */
export function fanOut(origin: { x: number; y: number }, count: number, distance = 150): { x: number; y: number }[] {
  const base = origin.x === 0 && origin.y === 0 ? -Math.PI / 2 : Math.atan2(origin.y, origin.x);
  const spread = Math.min(Math.PI * 0.9, 0.45 * Math.max(1, count - 1));
  return Array.from({ length: count }, (_, i) => {
    const angle = count === 1 ? base : base - spread / 2 + (spread * i) / (count - 1);
    return { x: round(origin.x + distance * Math.cos(angle)), y: round(origin.y + distance * Math.sin(angle)) };
  });
}
