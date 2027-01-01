import { haversine, validBpm, type TrackPoint } from "./tracks";

/**
 * Détail d'une séance gardé à l'import (31/12/2026, « oui » d'Alex) : l'allure kilomètre par kilomètre et
 * le temps passé à chaque fréquence cardiaque. Calculé une fois, à partir des points horodatés du fichier
 * ou de la route d'Apple Santé — la trace gardée, elle, n'a que des positions. Fonctions pures.
 *
 * Aucune position n'est gardée ici. Les zones se calculent à l'affichage, d'après la fréquence maximale
 * observée du moment : on garde donc un histogramme (secondes par tranche de 5 battements), pas des zones.
 */
export type Split = {
  /** Numéro du kilomètre (1, 2…) ; le dernier peut être incomplet. */
  km: number;
  meters: number;
  seconds: number;
  /** Fréquence cardiaque moyenne sur ce kilomètre, si elle est connue. */
  hr: number | null;
  /** Dénivelé positif sur ce kilomètre, si l'altitude est connue. */
  gain: number | null;
};

export const HR_BUCKET = 5;
export const HR_FROM = 30;
const HR_BUCKETS = (230 - HR_FROM) / HR_BUCKET;

export type HeartSample = { time: Date; bpm: number };
export type WorkoutDetail = {
  version: 1;
  splits: Split[];
  /** Secondes passées dans chaque tranche de 5 battements, à partir de 30 ; null sans cardio. */
  hr: number[] | null;
};

/** Au-delà, un trou entre deux points est une pause (montre en pause, signal perdu) : il ne compte pas. */
const PAUSE_SECONDS = 30;
/** En dessous de cette vitesse (mètres par seconde) sur un long trou, c'est un arrêt. */
const PAUSE_SPEED_MS = 0.5;
/** Entre deux mesures de cardio, on ne prolonge pas une valeur plus longtemps que ça. */
const HR_HOLD_SECONDS = 120;
const MAX_SPLITS = 400;
const MIN_LAST_SPLIT_M = 100;
const GAIN_STEP_M = 3;

type Timed = TrackPoint & { time: Date };

/** Fréquence moyenne entre deux instants : celle des points, sinon celle des mesures de la montre. */
function averageHr(points: readonly Timed[], samples: readonly HeartSample[], from: number, to: number): number | null {
  const values = [
    ...points.filter((p) => p.hr && p.time.getTime() >= from && p.time.getTime() <= to).map((p) => p.hr!),
    ...samples.filter((s) => s.time.getTime() >= from && s.time.getTime() <= to).map((s) => s.bpm),
  ];
  return values.length ? Math.round(values.reduce((a, b) => a + b, 0) / values.length) : null;
}

function histogram(readings: readonly { at: number; bpm: number }[], end: number): number[] | null {
  if (readings.length < 2) return null;
  const out = new Array<number>(HR_BUCKETS).fill(0);
  for (let i = 0; i < readings.length; i++) {
    const next = i + 1 < readings.length ? readings[i + 1]!.at : end;
    const seconds = Math.min(HR_HOLD_SECONDS, Math.max(0, (next - readings[i]!.at) / 1000));
    const bucket = Math.min(HR_BUCKETS - 1, Math.max(0, Math.floor((readings[i]!.bpm - HR_FROM) / HR_BUCKET)));
    out[bucket]! += seconds;
  }
  const rounded = out.map((s) => Math.round(s));
  return rounded.some((s) => s > 0) ? rounded : null;
}

/**
 * Le détail d'une séance. `points` : la trace telle que lue (avec ses heures) ; `samples` : les mesures de
 * cardio de la montre quand elles viennent à part (Apple Santé). Rien sans au moins deux points horodatés
 * ou deux mesures de cardio.
 */
export function buildDetail(points: readonly TrackPoint[], samples: readonly HeartSample[] = []): WorkoutDetail | null {
  const timed = points.filter((p): p is Timed => p.time !== null).sort((a, b) => a.time.getTime() - b.time.getTime());
  const heart = samples
    .map((s) => ({ time: s.time, bpm: validBpm(s.bpm) }))
    .filter((s): s is HeartSample => s.bpm !== null && !Number.isNaN(s.time.getTime()))
    .sort((a, b) => a.time.getTime() - b.time.getTime());

  const splits: Split[] = [];
  if (timed.length >= 2) {
    let meters = 0;
    let seconds = 0;
    let gain = 0;
    let hasEle = false;
    let reference: number | null = null;
    let startedAt = timed[0]!.time.getTime();
    const close = (endAt: number, length: number) => {
      splits.push({
        km: splits.length + 1,
        meters: Math.round(length),
        seconds: Math.round(seconds),
        hr: averageHr(timed, heart, startedAt, endAt),
        gain: hasEle ? Math.round(gain) : null,
      });
      meters -= length;
      seconds = 0;
      gain = 0;
      startedAt = endAt;
    };
    for (let i = 1; i < timed.length && splits.length < MAX_SPLITS; i++) {
      const a = timed[i - 1]!;
      const b = timed[i]!;
      const d = haversine(a, b);
      const dt = (b.time.getTime() - a.time.getTime()) / 1000;
      if (b.ele !== null) {
        hasEle = true;
        if (reference === null) reference = b.ele;
        else if (b.ele - reference >= GAIN_STEP_M) {
          gain += b.ele - reference;
          reference = b.ele;
        } else if (b.ele < reference) reference = b.ele;
      }
      // Une pause : un long trou pendant lequel on n'a presque pas avancé. Le temps ne compte pas, la distance si.
      // Un long trou où l'on a avancé (montre qui n'enregistre qu'un point par minute) n'est pas une pause.
      const moving = dt > PAUSE_SECONDS && d / dt < PAUSE_SPEED_MS ? 0 : dt;
      let left = d;
      let time = moving;
      // Un segment peut franchir un (ou plusieurs) kilomètres : son temps se partage au prorata de la distance.
      while (meters + left >= 1000 && splits.length < MAX_SPLITS) {
        const part = 1000 - meters;
        const share = d > 0 ? (part / d) * moving : 0;
        seconds += share;
        time -= share;
        left -= part;
        meters = 1000;
        const ratio = d > 0 ? 1 - left / d : 1;
        close(a.time.getTime() + ratio * (b.time.getTime() - a.time.getTime()), 1000);
      }
      meters += left;
      seconds += time;
    }
    if (meters >= MIN_LAST_SPLIT_M && splits.length < MAX_SPLITS) close(timed[timed.length - 1]!.time.getTime(), meters);
  }

  const fromPoints = timed.filter((p) => p.hr).map((p) => ({ at: p.time.getTime(), bpm: p.hr! }));
  const readings = fromPoints.length >= 2 ? fromPoints : heart.map((s) => ({ at: s.time.getTime(), bpm: s.bpm }));
  const end = readings.length ? readings[readings.length - 1]!.at + 1000 : 0;
  const hr = histogram(readings, end);
  if (!splits.length && !hr) return null;
  return { version: 1, splits, hr };
}

export const ZONES = [
  { id: 1, label: "Zone 1", hint: "très facile", from: 0 },
  { id: 2, label: "Zone 2", hint: "endurance", from: 0.6 },
  { id: 3, label: "Zone 3", hint: "soutenu", from: 0.7 },
  { id: 4, label: "Zone 4", hint: "dur", from: 0.8 },
  { id: 5, label: "Zone 5", hint: "maximal", from: 0.9 },
] as const;

export type ZoneTime = { id: number; label: string; hint: string; fromBpm: number; toBpm: number | null; seconds: number; share: number };

/**
 * Le temps passé dans chacune des cinq zones (60, 70, 80 et 90 % de la fréquence maximale). Les tranches de
 * 5 battements sont rangées d'après leur milieu : à un battement près, c'est une estimation, et l'écran le dit.
 */
export function zoneTimes(hr: readonly number[], maxHr: number): ZoneTime[] {
  const total = hr.reduce((a, b) => a + b, 0);
  const seconds = ZONES.map(() => 0);
  hr.forEach((s, i) => {
    const middle = HR_FROM + i * HR_BUCKET + HR_BUCKET / 2;
    let zone = 0;
    for (let z = 0; z < ZONES.length; z++) if (middle >= ZONES[z]!.from * maxHr) zone = z;
    seconds[zone]! += s;
  });
  return ZONES.map((z, i) => ({
    id: z.id,
    label: z.label,
    hint: z.hint,
    fromBpm: Math.round(z.from * maxHr),
    toBpm: i + 1 < ZONES.length ? Math.round(ZONES[i + 1]!.from * maxHr) - 1 : null,
    seconds: seconds[i]!,
    share: total > 0 ? seconds[i]! / total : 0,
  }));
}

/** Le kilomètre le plus rapide et le plus lent parmi les kilomètres entiers (pour les marquer à l'écran). */
export function splitExtremes(splits: readonly Split[]): { fastest: number | null; slowest: number | null } {
  const full = splits.filter((s) => s.meters >= 990 && s.seconds > 0);
  if (full.length < 2) return { fastest: null, slowest: null };
  const sorted = [...full].sort((a, b) => a.seconds - b.seconds);
  // Une sortie parfaitement régulière n'a ni kilomètre rapide ni kilomètre lent.
  if (sorted[sorted.length - 1]!.seconds - sorted[0]!.seconds < 3) return { fastest: null, slowest: null };
  return { fastest: sorted[0]!.km, slowest: sorted[sorted.length - 1]!.km };
}
