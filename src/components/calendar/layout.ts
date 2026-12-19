/**
 * Mise en page d'une journée de la vue semaine (fonction pure, testée) :
 * des événements qui se chevauchent se partagent la largeur en « couloirs ».
 */
export type DaySegment = { key: string; startMinutes: number; endMinutes: number };
export type PlacedSegment<T extends DaySegment> = T & { lane: number; lanes: number };

export const DAY_START_HOUR = 6;
export const DAY_END_HOUR = 24;

export function layoutDay<T extends DaySegment>(segments: T[]): PlacedSegment<T>[] {
  const sorted = [...segments].sort((a, b) => a.startMinutes - b.startMinutes || b.endMinutes - a.endMinutes);
  const placed: PlacedSegment<T>[] = [];
  let cluster: PlacedSegment<T>[] = [];
  let clusterEnd = -1;
  const laneEnds: number[] = [];

  const closeCluster = () => {
    const lanes = Math.max(1, ...cluster.map((s) => s.lane + 1));
    for (const s of cluster) s.lanes = lanes;
    cluster = [];
    laneEnds.length = 0;
  };

  for (const segment of sorted) {
    // Un événement de moins de 15 minutes occupe quand même 15 minutes à l'écran.
    const end = Math.max(segment.endMinutes, segment.startMinutes + 15);
    if (cluster.length && segment.startMinutes >= clusterEnd) closeCluster();
    let lane = laneEnds.findIndex((laneEnd) => laneEnd <= segment.startMinutes);
    if (lane === -1) {
      lane = laneEnds.length;
      laneEnds.push(end);
    } else laneEnds[lane] = end;
    const item = { ...segment, lane, lanes: 1 };
    cluster.push(item);
    placed.push(item);
    clusterEnd = Math.max(clusterEnd, end);
  }
  if (cluster.length) closeCluster();
  return placed;
}

/** Position verticale (en %) d'une heure de la journée dans la grille 6 h → 24 h. */
export function verticalPercent(minutes: number): number {
  const start = DAY_START_HOUR * 60;
  const span = (DAY_END_HOUR - DAY_START_HOUR) * 60;
  return (Math.min(Math.max(minutes - start, 0), span) / span) * 100;
}

/** Heure (HH:MM, au quart d'heure) correspondant à une position verticale dans la colonne. */
export function timeAtPercent(percent: number): string {
  const span = (DAY_END_HOUR - DAY_START_HOUR) * 60;
  const minutes = Math.min(Math.max(Math.round(((percent / 100) * span) / 15) * 15, 0), span - 15) + DAY_START_HOUR * 60;
  return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
}

/** Un rectangle à l'écran (celui de l'élément cliqué), en pixels. */
export type AnchorRect = { top: number; left: number; right: number; bottom: number };
export type WindowPlacement = { side: "right" | "left" | "bottom"; top: number; left: number };

/** Sous cette largeur, la fenêtre devient un panneau en bas de l'écran (plan unique 13). */
export const SHEET_BREAKPOINT = 700;

/**
 * Où ouvrir la fenêtre d'un événement (plan unique 13) : à droite de ce qu'on
 * a cliqué s'il y a la place, sinon à gauche, sinon du côté le plus large,
 * toujours entière à l'écran. Sur téléphone, un panneau en bas.
 */
export function placeWindow(
  anchor: AnchorRect,
  viewport: { width: number; height: number },
  size: { width: number; height: number },
  margin = 8,
): WindowPlacement {
  if (viewport.width <= SHEET_BREAKPOINT) return { side: "bottom", top: 0, left: 0 };
  const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), Math.max(min, max));
  const rightRoom = viewport.width - margin - anchor.right;
  const leftRoom = anchor.left - margin;
  const side = rightRoom >= size.width + margin || rightRoom >= leftRoom ? "right" : "left";
  const left = side === "right" ? anchor.right + margin : anchor.left - margin - size.width;
  return {
    side,
    left: clamp(left, margin, viewport.width - margin - size.width),
    top: clamp(anchor.top, margin, viewport.height - margin - size.height),
  };
}

/** Taille d'affichage d'un événement : très court (≤ 10 min), court (< 30 min) ou normal. */
export function eventSize(minutes: number): "tiny" | "short" | "normal" {
  if (minutes <= 10) return "tiny";
  if (minutes < 30) return "short";
  return "normal";
}

/** « 09:05 » → « 9:05 » : l'heure de début, la plus courte possible pour un petit bloc. */
export function compactTime(minutes: number): string {
  return `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, "0")}`;
}

// ── Gestes (plan unique 14) ──────────────────────────────────────────────
const STEP = 15;
const GRID_START = DAY_START_HOUR * 60;
const GRID_END = DAY_END_HOUR * 60;

/** Minutes de la journée (au quart d'heure) à une hauteur de la colonne, en %. */
export function minutesAtPercent(percent: number): number {
  const raw = GRID_START + (Math.min(Math.max(percent, 0), 100) / 100) * (GRID_END - GRID_START);
  return Math.min(Math.max(Math.round(raw / STEP) * STEP, GRID_START), GRID_END);
}

/** Le créneau tracé entre deux hauteurs, dans un sens ou dans l'autre ; un quart d'heure au moins. */
export function selectionSpan(a: number, b: number): { start: number; end: number } {
  const start = Math.min(a, b);
  const end = Math.max(a, b);
  if (end - start >= STEP) return { start, end };
  return start + STEP <= GRID_END ? { start, end: start + STEP } : { start: GRID_END - STEP, end: GRID_END };
}

/**
 * Un rendez-vous déplacé de `delta` minutes : même durée, gardé dans la grille
 * (6 h → minuit). Le jour d'arrivée est celui de la colonne sous le pointeur.
 */
export function movedSpan(startMinutes: number, endMinutes: number, delta: number): { start: number; end: number } {
  const duration = endMinutes - startMinutes;
  const start = Math.min(Math.max(Math.round((startMinutes + delta) / STEP) * STEP, GRID_START), GRID_END - duration);
  return { start, end: start + duration };
}

const hhmm = (minutes: number) => `${String(Math.floor(minutes / 60) % 24).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;

/** Les champs du formulaire (heure de Bruxelles) d'un créneau d'une journée ; minuit est le lendemain à 00:00. */
export function spanFields(date: string, start: number, end: number, nextDay: (date: string) => string) {
  return {
    startDate: date,
    startTime: hhmm(start),
    endDate: end >= 1440 ? nextDay(date) : date,
    endTime: hhmm(end),
  };
}
