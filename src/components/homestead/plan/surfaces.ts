import * as THREE from "three";

/**
 * Les matières du rendu soigné (30/12/2026) : tuiles, bardage, pierre, crépi, herbe, gravier, terre. Chaque
 * texture est dessinée une fois par le code, dans un petit carré qui se répète ; rien n'est téléchargé.
 * Une texture module la couleur du plan (elle reste proche du blanc) : la couleur choisie par Alex est gardée.
 */
export type Surface = {
  /** Variation de teinte, multipliée à la couleur. */
  map: THREE.Texture;
  /** Relief (le même dessin, lu en hauteur). */
  bump: THREE.Texture;
  bumpScale: number;
  roughness: number;
  /** Côté du carré, en mètres. */
  meters: number;
};

export type SurfaceKind = "tiles" | "planks" | "stone" | "render" | "grass" | "gravel" | "soil";

/** Bruit répétable, sans dépendre du hasard du navigateur : le même dessin à chaque ouverture. */
function noise(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Painter = (ctx: CanvasRenderingContext2D, size: number, random: () => number) => void;

const grey = (level: number) => {
  const v = Math.max(0, Math.min(255, Math.round(level * 255)));
  return `rgb(${v},${v},${v})`;
};

/** Des taches douces, pour qu'une grande surface ne soit pas un aplat. */
function mottle(ctx: CanvasRenderingContext2D, size: number, random: () => number, count: number, spread: number, radius: number): void {
  for (let i = 0; i < count; i++) {
    const x = random() * size;
    const y = random() * size;
    const r = radius * (0.5 + random());
    const level = Math.round(255 * (1 - spread * random()));
    // Dessiné aussi de l'autre côté des bords : le carré se répète sans couture. Une tache est un disque
    // aux bords fondus : un carré se verrait.
    for (const dx of [-size, 0, size]) {
      for (const dy of [-size, 0, size]) {
        const blot = ctx.createRadialGradient(x + dx, y + dy, 0, x + dx, y + dy, r);
        blot.addColorStop(0, `rgba(${level},${level},${level},0.4)`);
        blot.addColorStop(1, `rgba(${level},${level},${level},0)`);
        ctx.fillStyle = blot;
        ctx.fillRect(x + dx - r, y + dy - r, r * 2, r * 2);
      }
    }
  }
  ctx.globalAlpha = 1;
}

const PAINTERS: Record<SurfaceKind, { paint: Painter; size: number; meters: number; bumpScale: number; roughness: number }> = {
  // Quatre rangs de tuiles : un trait sombre au bas de chaque rang, des joints en quinconce.
  tiles: {
    size: 128,
    meters: 1.4,
    bumpScale: 1.6,
    roughness: 0.82,
    paint(ctx, size, random) {
      const rows = 4;
      const h = size / rows;
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < 4; c++) {
          const w = size / 4;
          const x = c * w + (r % 2 ? w / 2 : 0);
          ctx.fillStyle = grey(0.86 + random() * 0.14);
          ctx.fillRect(x, r * h, w, h);
          ctx.fillRect(x - size, r * h, w, h);
          ctx.fillStyle = grey(0.62);
          ctx.fillRect(x, r * h, 1.5, h);
          ctx.fillRect(x - size, r * h, 1.5, h);
        }
        const shade = ctx.createLinearGradient(0, r * h, 0, (r + 1) * h);
        shade.addColorStop(0, "rgba(0,0,0,0.30)");
        shade.addColorStop(0.18, "rgba(0,0,0,0)");
        shade.addColorStop(1, "rgba(255,255,255,0.10)");
        ctx.fillStyle = shade;
        ctx.fillRect(0, r * h, size, h);
      }
    },
  },
  // Bardage : des planches verticales, un joint sombre entre deux.
  planks: {
    size: 128,
    meters: 1.2,
    bumpScale: 1.2,
    roughness: 0.78,
    paint(ctx, size, random) {
      const boards = 8;
      const w = size / boards;
      for (let b = 0; b < boards; b++) {
        ctx.fillStyle = grey(0.84 + random() * 0.16);
        ctx.fillRect(b * w, 0, w, size);
        ctx.fillStyle = grey(0.55);
        ctx.fillRect(b * w, 0, 1.5, size);
        ctx.globalAlpha = 0.12;
        ctx.fillStyle = grey(0.5);
        for (let i = 0; i < 6; i++) ctx.fillRect(b * w + 2 + random() * (w - 4), 0, 0.6, size);
        ctx.globalAlpha = 1;
      }
    },
  },
  // Pierre : des assises de moellons, joints clairs en creux.
  stone: {
    size: 128,
    meters: 1.6,
    bumpScale: 1.4,
    roughness: 0.92,
    paint(ctx, size, random) {
      const rows = 4;
      const h = size / rows;
      ctx.fillStyle = grey(0.7);
      ctx.fillRect(0, 0, size, size);
      for (let r = 0; r < rows; r++) {
        let x = r % 2 ? -size / 6 : 0;
        while (x < size) {
          const w = size * (0.22 + random() * 0.16);
          ctx.fillStyle = grey(0.84 + random() * 0.16);
          ctx.fillRect(x + 1.5, r * h + 1.5, w - 3, h - 3);
          x += w;
        }
      }
    },
  },
  render: {
    size: 128,
    meters: 2,
    bumpScale: 0.5,
    roughness: 0.95,
    paint(ctx, size, random) {
      ctx.fillStyle = grey(0.96);
      ctx.fillRect(0, 0, size, size);
      mottle(ctx, size, random, 900, 0.1, 3);
    },
  },
  grass: {
    size: 256,
    meters: 9,
    bumpScale: 0.6,
    roughness: 1,
    paint(ctx, size, random) {
      ctx.fillStyle = grey(0.93);
      ctx.fillRect(0, 0, size, size);
      mottle(ctx, size, random, 260, 0.16, 34);
      mottle(ctx, size, random, 2600, 0.14, 3);
    },
  },
  gravel: {
    size: 128,
    meters: 1.5,
    bumpScale: 1,
    roughness: 1,
    paint(ctx, size, random) {
      ctx.fillStyle = grey(0.9);
      ctx.fillRect(0, 0, size, size);
      mottle(ctx, size, random, 1800, 0.3, 3);
    },
  },
  soil: {
    size: 128,
    meters: 1.2,
    bumpScale: 1.2,
    roughness: 1,
    paint(ctx, size, random) {
      ctx.fillStyle = grey(0.9);
      ctx.fillRect(0, 0, size, size);
      mottle(ctx, size, random, 700, 0.35, 5);
    },
  },
};

const cache = new Map<SurfaceKind, Surface>();

/** La matière demandée, dessinée à la première demande. Nul hors navigateur. */
export function surface(kind: SurfaceKind, anisotropy = 4): Surface | null {
  if (typeof document === "undefined") return null;
  const known = cache.get(kind);
  if (known) return known;
  const spec = PAINTERS[kind];
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = spec.size;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  spec.paint(ctx, spec.size, noise(kind.length * 7919 + kind.charCodeAt(0)));
  const make = (colour: boolean) => {
    const texture = new THREE.CanvasTexture(canvas);
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    texture.anisotropy = anisotropy;
    if (colour) texture.colorSpace = THREE.SRGBColorSpace;
    // Partagée par toutes les parties du plan : la scène ne la libère pas quand elle se reconstruit.
    texture.userData.shared = true;
    return texture;
  };
  const made: Surface = { map: make(true), bump: make(false), bumpScale: spec.bumpScale, roughness: spec.roughness, meters: spec.meters };
  cache.set(kind, made);
  return made;
}

/**
 * Coordonnées de texture en mètres pour un pavé : sans cela, le dessin s'étire sur chaque face quelle que soit
 * sa taille. Les faces d'un `BoxGeometry` vont par paires : ±x (profondeur × hauteur), ±y (largeur ×
 * profondeur), ±z (largeur × hauteur).
 */
export function boxUvInMeters(geometry: THREE.BoxGeometry, meters: number): void {
  const { width, height, depth } = geometry.parameters;
  const sizes: [number, number][] = [
    [depth, height],
    [depth, height],
    [width, depth],
    [width, depth],
    [width, height],
    [width, height],
  ];
  const uv = geometry.attributes.uv!;
  const perFace = uv.count / 6;
  for (let i = 0; i < uv.count; i++) {
    const [u, v] = sizes[Math.floor(i / perFace)]!;
    uv.setXY(i, (uv.getX(i) * u) / meters, (uv.getY(i) * v) / meters);
  }
  uv.needsUpdate = true;
}

/**
 * Coordonnées de texture d'un toit à pans : les rangs de tuiles sont des lignes de niveau (v suit la hauteur le
 * long de la pente), et u court le long du bas du pan. La géométrie n'a pas d'index (trois sommets par face).
 */
export function roofUvInMeters(geometry: THREE.BufferGeometry, meters: number): void {
  const pos = geometry.attributes.position!;
  const normal = geometry.attributes.normal!;
  const uv = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    const nx = normal.getX(i);
    const ny = Math.max(0.2, Math.abs(normal.getY(i)));
    const nz = normal.getZ(i);
    const along = Math.abs(nx) > Math.abs(nz) ? pos.getZ(i) : pos.getX(i);
    // Sur un pan incliné, monter de y revient à parcourir y / sin(pente) = y / sqrt(1 - ny²) le long de la pente.
    const slope = pos.getY(i) / Math.max(0.25, Math.sqrt(1 - ny * ny));
    uv[i * 2] = along / meters;
    uv[i * 2 + 1] = slope / meters;
  }
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
}
