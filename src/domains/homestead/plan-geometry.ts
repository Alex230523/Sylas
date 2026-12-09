/**
 * Plan 3D du Homestead (lot 10) : géométrie pure — emprises tournées, terrain,
 * relief en grille, niveaux d'un bâtiment, pente des rigoles. Partagée par le
 * serveur (validation) et la page (dessin, outils de relief).
 *
 * Repère : mètres, x vers l'est, y vers le sud, z vers le haut.
 */
export type Point = [number, number];

export type Box = { x: number; y: number; w: number; d: number; rotation: number };

/** Coins de l'emprise d'une partie, tournée autour de son centre (sens des aiguilles d'une montre vu du ciel). */
export function footprint(box: Box): Point[] {
  const cx = box.x + box.w / 2;
  const cy = box.y + box.d / 2;
  const a = (box.rotation * Math.PI) / 180;
  const cos = Math.cos(a);
  const sin = Math.sin(a);
  const corners: Point[] = [
    [box.x, box.y],
    [box.x + box.w, box.y],
    [box.x + box.w, box.y + box.d],
    [box.x, box.y + box.d],
  ];
  return corners.map(([x, y]) => {
    const dx = x - cx;
    const dy = y - cy;
    return [round(cx + dx * cos - dy * sin), round(cy + dx * sin + dy * cos)];
  });
}

function round(n: number): number {
  return Math.round(n * 1000) / 1000;
}

export function center(box: Box): Point {
  return [box.x + box.w / 2, box.y + box.d / 2];
}

/** Aire d'un polygone (formule du lacet), en m². */
export function polygonArea(points: Point[]): number {
  let sum = 0;
  for (let i = 0; i < points.length; i++) {
    const [x1, y1] = points[i]!;
    const [x2, y2] = points[(i + 1) % points.length]!;
    sum += x1 * y2 - x2 * y1;
  }
  return Math.abs(sum) / 2;
}

export function pointInPolygon([x, y]: Point, polygon: Point[]): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [xi, yi] = polygon[i]!;
    const [xj, yj] = polygon[j]!;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

export type Terrain = { width: number; depth: number; outline: Point[] | null };

/** Contour du terrain : le vrai, sinon le rectangle. */
export function terrainOutline(terrain: Terrain): Point[] {
  return (
    terrain.outline ?? [
      [0, 0],
      [terrain.width, 0],
      [terrain.width, terrain.depth],
      [0, terrain.depth],
    ]
  );
}

/** La partie tient-elle sur le terrain ? (un coin posé sur la limite compte comme dedans) */
export function insideTerrain(box: Box, terrain: Terrain): boolean {
  const outline = terrainOutline(terrain);
  const eps = 0.01;
  return footprint(box).every(([x, y]) => {
    if (!terrain.outline) return x >= -eps && y >= -eps && x <= terrain.width + eps && y <= terrain.depth + eps;
    return pointInPolygon([x, y], outline) || outline.some(([ox, oy]) => Math.hypot(ox - x, oy - y) < 0.05);
  });
}

// ── Relief ────────────────────────────────────────────────────────────

/** Relief : hauteurs en centimètres, `relief[rangée][colonne]`, un point tous les `step` mètres. */
export type Relief = number[][];

export const MAX_RELIEF_CELLS = 40_000;

export function reliefSize(width: number, depth: number, step: number): { cols: number; rows: number } {
  return { cols: Math.floor(width / step) + 1, rows: Math.floor(depth / step) + 1 };
}

export function flatRelief(width: number, depth: number, step: number): Relief {
  const { cols, rows } = reliefSize(width, depth, step);
  return Array.from({ length: rows }, () => Array.from({ length: cols }, () => 0));
}

/** Vrai si le relief a la taille attendue pour ce terrain et ce pas. */
export function reliefFits(relief: Relief, width: number, depth: number, step: number): boolean {
  const { cols, rows } = reliefSize(width, depth, step);
  return relief.length === rows && relief.every((row) => row.length === cols);
}

/** Hauteur du sol (m) en un point, interpolée entre les quatre points de grille voisins. */
export function heightAt(relief: Relief | null, step: number, x: number, y: number): number {
  if (!relief || !relief.length) return 0;
  const rows = relief.length;
  const cols = relief[0]!.length;
  const gx = Math.min(Math.max(x / step, 0), cols - 1);
  const gy = Math.min(Math.max(y / step, 0), rows - 1);
  const x0 = Math.floor(gx);
  const y0 = Math.floor(gy);
  const x1 = Math.min(x0 + 1, cols - 1);
  const y1 = Math.min(y0 + 1, rows - 1);
  const fx = gx - x0;
  const fy = gy - y0;
  const h = (r: number, c: number) => (relief[r]?.[c] ?? 0) / 100;
  const top = h(y0, x0) * (1 - fx) + h(y0, x1) * fx;
  const bottom = h(y1, x0) * (1 - fx) + h(y1, x1) * fx;
  return top * (1 - fy) + bottom * fy;
}

export type BrushMode = "raise" | "lower" | "flatten" | "smooth";

/**
 * Coup de pinceau sur le relief (outil « Modeler le relief ») : monte, creuse,
 * aplanit à la hauteur du centre ou adoucit, avec un effet qui diminue vers le
 * bord du cercle. Renvoie une nouvelle grille ; l'ancienne n'est pas touchée.
 */
export function brush(relief: Relief, step: number, at: Point, options: { radius: number; mode: BrushMode; amountCm?: number }): Relief {
  const { radius, mode } = options;
  const amount = options.amountCm ?? 20;
  const target = Math.round(heightAt(relief, step, at[0], at[1]) * 100);
  return relief.map((row, r) =>
    row.map((value, c) => {
      const dist = Math.hypot(c * step - at[0], r * step - at[1]);
      if (dist > radius) return value;
      const weight = 1 - dist / radius;
      let next = value;
      if (mode === "raise") next = value + amount * weight;
      else if (mode === "lower") next = value - amount * weight;
      else if (mode === "flatten") next = value + (target - value) * Math.min(1, weight * 1.5);
      else {
        const around = [relief[r - 1]?.[c], relief[r + 1]?.[c], row[c - 1], row[c + 1]].filter((v): v is number => v !== undefined);
        const mean = around.reduce((a, b) => a + b, value) / (around.length + 1);
        next = value + (mean - value) * weight;
      }
      return Math.max(-5000, Math.min(5000, Math.round(next)));
    }),
  );
}

// ── Rigoles ───────────────────────────────────────────────────────────

export type SlopeReport = {
  /** Dénivelé du premier au dernier point (m, positif = ça descend). */
  drop: number;
  length: number;
  /** Pente moyenne en %. */
  slopePct: number;
  /** Tronçons où l'eau devrait remonter (index du tronçon, montée en cm). */
  uphill: { segment: number; riseCm: number }[];
};

/**
 * Une rigole coule de son premier à son dernier point : chaque tronçon doit
 * descendre (une montée de plus de 2 cm est signalée) — l'eau ne remonte pas.
 */
export function rigoleSlope(points: Point[], relief: Relief | null, step: number): SlopeReport {
  const heights = points.map(([x, y]) => heightAt(relief, step, x, y));
  let length = 0;
  const uphill: SlopeReport["uphill"] = [];
  for (let i = 1; i < points.length; i++) {
    length += Math.hypot(points[i]![0] - points[i - 1]![0], points[i]![1] - points[i - 1]![1]);
    const rise = heights[i]! - heights[i - 1]!;
    if (rise > 0.02) uphill.push({ segment: i - 1, riseCm: Math.round(rise * 100) });
  }
  const drop = heights[0]! - heights[heights.length - 1]!;
  return { drop: round(drop), length: round(length), slopePct: length ? Math.round((drop / length) * 1000) / 10 : 0, uphill };
}

export function polylineLength(points: Point[]): number {
  let length = 0;
  for (let i = 1; i < points.length; i++) length += Math.hypot(points[i]![0] - points[i - 1]![0], points[i]![1] - points[i - 1]![1]);
  return round(length);
}

// ── Niveaux ───────────────────────────────────────────────────────────

export type Level = { level: number; name: string; heightM: number };

/** Altitude (m, depuis le sol) du plancher de chaque niveau : les étages au-dessus, les sous-sols en dessous. */
export function levelBases(levels: Level[]): Map<number, number> {
  const sorted = [...levels].sort((a, b) => a.level - b.level);
  const bases = new Map<number, number>();
  let z = 0;
  for (const l of sorted.filter((l) => l.level >= 0)) {
    bases.set(l.level, z);
    z += l.heightM;
  }
  z = 0;
  for (const l of sorted.filter((l) => l.level < 0).reverse()) {
    z -= l.heightM;
    bases.set(l.level, z);
  }
  return bases;
}

/** Hauteur hors sol d'un bâtiment : ses niveaux du rez-de-chaussée vers le haut. */
export function aboveGroundHeight(levels: Level[]): number {
  return levels.filter((l) => l.level >= 0).reduce((sum, l) => sum + l.heightM, 0);
}

/** Prochain niveau libre au-dessus (étage) ou en dessous (sous-sol), dans les limites -3 à 6. */
export function nextLevel(levels: Level[], direction: "up" | "down"): number | null {
  const existing = levels.map((l) => l.level);
  if (direction === "up") {
    const next = existing.length ? Math.max(...existing.filter((l) => l >= 0), -1) + 1 : 0;
    return next <= 6 ? next : null;
  }
  const next = Math.min(...existing.filter((l) => l < 0), 0) - 1;
  return next >= -3 ? next : null;
}

/**
 * Une partie tournée autour d'un point (le centre de son bâtiment ou de sa
 * pièce) : son centre tourne avec, et son angle s'ajoute. Même sens que
 * `footprint` (aiguilles d'une montre vu du ciel) ; au centimètre près.
 */
export function rotateAround(box: Box, pivot: Point, degrees: number): Box {
  const [cx, cy] = center(box);
  const a = (degrees * Math.PI) / 180;
  const dx = cx - pivot[0];
  const dy = cy - pivot[1];
  const nx = pivot[0] + dx * Math.cos(a) - dy * Math.sin(a);
  const ny = pivot[1] + dx * Math.sin(a) + dy * Math.cos(a);
  const cm = (n: number) => Math.round(n * 100) / 100;
  return {
    x: cm(nx - box.w / 2),
    y: cm(ny - box.d / 2),
    w: box.w,
    d: box.d,
    rotation: (((box.rotation + Math.round(degrees)) % 360) + 360) % 360,
  };
}

/**
 * Une partie posée dans son parent comme s'il n'était pas tourné (coin à
 * 50 cm du sien, par exemple), ramenée dans le parent tel qu'il est : une
 * pièce ajoutée à un bâtiment tourné de 30° est tournée de 30° avec lui.
 */
export function placeInParent(parent: Box, local: Omit<Box, "rotation">): Box {
  return rotateAround({ ...local, rotation: 0 }, center(parent), parent.rotation);
}

export type RoofKind = "gable" | "hip" | "shed";

/**
 * Un toit en triangles (repère local : x le long du faîtage, z en travers, y
 * vers le haut, origine au centre du haut des murs). Les pans débordent des
 * murs de `overhang` et passent par le haut des murs ; les pignons et les
 * murs d'un appentis (`gable`) sont dans le plan des murs, sous le débord. Faces tournées vers
 * l'extérieur (sens trigonométrique vu de dehors).
 */
export type RoofShape = { positions: number[]; slope: number[]; gable: number[]; length: number; span: number; rise: number };

export function roofShape(kind: RoofKind, length: number, span: number, overhang: number): RoofShape {
  const L = length + 2 * overhang;
  const S = span + 2 * overhang;
  const rise = kind === "shed" ? Math.min(1.2, S * 0.15) : Math.min(2.6, S * 0.3);
  const positions: number[] = [];
  const slope: number[] = [];
  const gable: number[] = [];
  const vertex = (x: number, y: number, z: number) => {
    positions.push(x, y, z);
    return positions.length / 3 - 1;
  };
  const fan = (target: number[], ids: number[]) => {
    for (let i = 1; i + 1 < ids.length; i++) target.push(ids[0]!, ids[i]!, ids[i + 1]!);
  };
  const xw = length / 2; // plan des murs (pignons)
  const zw = span / 2;
  if (kind === "shed") {
    // Un seul pan : haut côté z−, bas côté z+ (15 cm au bord du débord).
    const lo = 0.15;
    const height = (z: number) => lo + ((rise - lo) * (S / 2 - z)) / S;
    fan(slope, [
      vertex(-L / 2, height(-S / 2), -S / 2),
      vertex(-L / 2, lo, S / 2),
      vertex(L / 2, lo, S / 2),
      vertex(L / 2, height(-S / 2), -S / 2),
    ]);
    for (const side of [-1, 1]) {
      const x = side * xw;
      const ids = [vertex(x, 0, -zw), vertex(x, 0, zw), vertex(x, height(zw), zw), vertex(x, height(-zw), -zw)];
      fan(gable, side > 0 ? [...ids].reverse() : ids);
    }
    fan(gable, [vertex(-xw, 0, -zw), vertex(-xw, height(-zw), -zw), vertex(xw, height(-zw), -zw), vertex(xw, 0, -zw)]);
    fan(gable, [vertex(xw, 0, zw), vertex(xw, height(zw), zw), vertex(-xw, height(zw), zw), vertex(-xw, 0, zw)]);
    return { positions, slope, gable, length: L, span: S, rise };
  }
  // Deux pans (et deux croupes pour un toit à quatre pans) ; le faîtage court le long du grand côté.
  // Le pan passe par le haut des murs : le débord descend sous ce niveau, comme une vraie gouttière.
  const drop = (rise * overhang) / (S / 2);
  const a = kind === "hip" ? Math.max(0, (L - S) / 2) : L / 2;
  const e0 = vertex(-L / 2, -drop, -S / 2);
  const e1 = vertex(L / 2, -drop, -S / 2);
  const e2 = vertex(L / 2, -drop, S / 2);
  const e3 = vertex(-L / 2, -drop, S / 2);
  const r0 = vertex(-a, rise - drop, 0);
  const r1 = vertex(a, rise - drop, 0);
  slope.push(e0, r0, r1, e0, r1, e1, e2, r1, r0, e2, r0, e3);
  if (kind === "hip") {
    slope.push(e1, r1, e2, e3, r0, e0);
  } else {
    // Pignons : dans le plan des murs, du haut des murs jusqu'au faîtage.
    for (const side of [-1, 1]) {
      const x = side * xw;
      const ids = [vertex(x, 0, -zw), vertex(x, 0, zw), vertex(x, rise - drop, 0)];
      fan(gable, side > 0 ? [...ids].reverse() : ids);
    }
  }
  return { positions, slope, gable, length: L, span: S, rise };
}
