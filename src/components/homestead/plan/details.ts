/**
 * Rendu soigné : les détails qui font qu'un volume ressemble à un bâtiment ou à un arbre (encadrements des
 * arcades, feuillages en plusieurs masses). Rien ici ne vient du plan d'Alex : ce sont des habillages, dessinés
 * seulement en rendu soigné, et toujours les mêmes pour une même partie (pas de hasard d'un affichage à l'autre).
 */
import * as THREE from "three";

/** Un tirage reproductible à partir d'un identifiant : le même arbre garde la même silhouette à chaque affichage. */
export function seeded(id: string): () => number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  let state = h >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export type Blob = { x: number; y: number; z: number; r: number; shade: number };

/**
 * Les masses d'un feuillage rond, dans un houppier de largeur et de hauteur 1 centré sur l'origine : une masse
 * centrale et une couronne de masses plus petites. `shade` éclaircit ou fonce un peu chaque masse (−1 à 1).
 */
export function crownBlobs(random: () => number): Blob[] {
  const blobs: Blob[] = [{ x: 0, y: 0.04, z: 0, r: 0.36, shade: 0 }];
  const around = 5;
  const start = random() * Math.PI * 2;
  for (let i = 0; i < around; i++) {
    const turn = start + (i / around) * Math.PI * 2 + (random() - 0.5) * 0.5;
    const reach = 0.2 + random() * 0.06;
    blobs.push({
      x: Math.cos(turn) * reach,
      y: -0.14 + random() * 0.16,
      z: Math.sin(turn) * reach,
      r: 0.22 + random() * 0.07,
      shade: random() * 2 - 1,
    });
  }
  blobs.push({ x: (random() - 0.5) * 0.12, y: 0.24, z: (random() - 0.5) * 0.12, r: 0.24, shade: 0.6 });
  return blobs;
}

/** L'encadrement d'une arcade : un bandeau de pierre d'épaisseur `band` autour de l'ouverture, en léger relief. */
export function archSurround(width: number, height: number, band: number, relief: number): THREE.ExtrudeGeometry {
  const outline = (aw: number, top: number, path: THREE.Shape | THREE.Path) => {
    const straight = Math.max(0.2, height - width / 2);
    path.moveTo(-aw / 2, 0);
    path.lineTo(-aw / 2, straight);
    path.absarc(0, straight, top, Math.PI, 0, true);
    path.lineTo(aw / 2, 0);
    path.lineTo(-aw / 2, 0);
  };
  const shape = new THREE.Shape();
  outline(width + 2 * band, width / 2 + band, shape);
  const hole = new THREE.Path();
  outline(width, width / 2, hole);
  shape.holes.push(hole);
  return new THREE.ExtrudeGeometry(shape, { depth: relief, bevelEnabled: false, curveSegments: 12 });
}
