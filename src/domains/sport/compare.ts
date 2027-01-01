import type { Keyring } from "../../lib/crypto/field-encryption";
import type { Queryable } from "../../lib/db";
import { localDate } from "../../lib/time";
import { feelingLabel, formatDistance, formatDuration, formatPace, sportLabel } from "./format";
import type { Split } from "./splits";
import { readDetail } from "./workout-detail";
import { paceSecondsPerKm } from "./workout-sheet";
import { getWorkout, type Workout } from "./workouts";

/**
 * Comparer deux séances au choix (refonte des écrans Sport, idée retenue par Alex le 30/12/2026) : les mêmes
 * chiffres côte à côte, avec leur écart. Aucun jugement : « mieux » n'est dit que pour l'allure, et seulement
 * entre deux séances du même sport. Fonctions pures, sauf le chargement.
 */
export type CompareRow = {
  label: string;
  a: string;
  b: string;
  /** L'écart de A par rapport à B, écrit (« 12 s de moins au km », « + 1,2 km ») ; vide quand il n'y en a pas. */
  delta: string;
};

const signed = (n: number, unit: string, digits = 0) =>
  n === 0 ? "=" : `${n > 0 ? "+" : "−"} ${Math.abs(n).toLocaleString("fr-BE", { maximumFractionDigits: digits })} ${unit}`;

function durationDelta(a: number, b: number): string {
  const d = Math.round((a - b) / 60);
  return d === 0 ? "=" : `${d > 0 ? "+" : "−"} ${formatDuration(Math.abs(d) * 60)}`;
}

/** Les lignes de la comparaison ; une mesure absente des deux côtés n'a pas de ligne. */
export function compareRows(a: Workout, b: Workout): CompareRow[] {
  const rows: CompareRow[] = [];
  const dash = "—";
  const push = (label: string, av: string | null, bv: string | null, delta: string) => {
    if (av === null && bv === null) return;
    rows.push({ label, a: av ?? dash, b: bv ?? dash, delta });
  };
  push(
    "Distance",
    a.distanceM ? formatDistance(a.distanceM) : null,
    b.distanceM ? formatDistance(b.distanceM) : null,
    a.distanceM && b.distanceM ? signed(Math.round((a.distanceM - b.distanceM) / 100) / 10, "km", 1) : "",
  );
  push(
    "Temps",
    a.durationSeconds ? formatDuration(a.durationSeconds) : null,
    b.durationSeconds ? formatDuration(b.durationSeconds) : null,
    a.durationSeconds && b.durationSeconds ? durationDelta(a.durationSeconds, b.durationSeconds) : "",
  );
  const pa = paceSecondsPerKm(a.durationSeconds, a.distanceM);
  const pb = paceSecondsPerKm(b.durationSeconds, b.distanceM);
  const paceDelta = pa !== null && pb !== null ? Math.round(pa - pb) : null;
  push(
    "Allure",
    formatPace(a.sport, a.durationSeconds, a.distanceM),
    formatPace(b.sport, b.durationSeconds, b.distanceM),
    paceDelta === null || a.sport !== b.sport
      ? ""
      : Math.abs(paceDelta) < 3
        ? "même allure"
        : `${Math.abs(paceDelta)} s ${paceDelta < 0 ? "de moins" : "de plus"} au km`,
  );
  push(
    "Cardio moyen",
    a.avgHr ? `${a.avgHr} bpm` : null,
    b.avgHr ? `${b.avgHr} bpm` : null,
    a.avgHr && b.avgHr ? signed(a.avgHr - b.avgHr, "bpm") : "",
  );
  push(
    "Cardio maximal",
    a.maxHr ? `${a.maxHr} bpm` : null,
    b.maxHr ? `${b.maxHr} bpm` : null,
    a.maxHr && b.maxHr ? signed(a.maxHr - b.maxHr, "bpm") : "",
  );
  push(
    "Dénivelé",
    a.elevationGainM ? `+ ${a.elevationGainM} m` : null,
    b.elevationGainM ? `+ ${b.elevationGainM} m` : null,
    a.elevationGainM && b.elevationGainM ? signed(a.elevationGainM - b.elevationGainM, "m") : "",
  );
  push(
    "Énergie",
    a.activeKcal ? `${a.activeKcal} kcal` : null,
    b.activeKcal ? `${b.activeKcal} kcal` : null,
    a.activeKcal && b.activeKcal ? signed(a.activeKcal - b.activeKcal, "kcal") : "",
  );
  push("Ressenti", feelingLabel(a.feeling), feelingLabel(b.feeling), "");
  return rows;
}

/** La phrase du haut : ce qui change entre les deux, en une ligne ; null quand rien n'est comparable. */
export function compareSentence(a: Workout, b: Workout): string | null {
  if (a.sport !== b.sport) return "Deux sports différents : les chiffres sont côte à côte, sans écart d'allure.";
  const pa = paceSecondsPerKm(a.durationSeconds, a.distanceM);
  const pb = paceSecondsPerKm(b.durationSeconds, b.distanceM);
  const parts: string[] = [];
  if (pa !== null && pb !== null) {
    const d = Math.round(pa - pb);
    parts.push(Math.abs(d) < 3 ? "même allure" : `${Math.abs(d)} s ${d < 0 ? "de moins" : "de plus"} au kilomètre`);
  }
  if (a.avgHr && b.avgHr) {
    const d = a.avgHr - b.avgHr;
    parts.push(Math.abs(d) < 2 ? "même fréquence cardiaque" : `${Math.abs(d)} battements ${d < 0 ? "de moins" : "de plus"} par minute`);
  }
  return parts.length ? `La première, face à la seconde : ${parts.join(", ")}.` : null;
}

export type CompareChoice = {
  id: string;
  title: string;
  day: string;
  sport: string;
  distanceM: number | null;
  durationSeconds: number | null;
};

/** Les séances proposées pour la comparaison : les vingt dernières du même sport, sauf celle-ci. */
export async function compareChoices(db: Queryable, workout: Workout, limit = 20): Promise<CompareChoice[]> {
  const { rows } = await db.query<{
    id: string;
    title: string;
    started_at: Date;
    sport: Workout["sport"];
    distance_m: string | null;
    duration_seconds: number | null;
  }>(
    `SELECT w.item_id AS id, i.title, w.started_at, w.sport, w.distance_m, w.duration_seconds
       FROM workouts w JOIN items i ON i.id = w.item_id
      WHERE i.archived_at IS NULL AND w.status = 'done' AND w.sport = $2 AND w.item_id <> $1
      ORDER BY w.started_at DESC LIMIT $3`,
    [workout.id, workout.sport, limit],
  );
  return rows.map((r) => ({
    id: r.id,
    title: r.title,
    day: localDate(r.started_at),
    sport: sportLabel(r.sport),
    distanceM: r.distance_m === null ? null : Number(r.distance_m),
    durationSeconds: r.duration_seconds,
  }));
}

export type SplitCompareRow = {
  km: number;
  /** Secondes de chaque séance sur ce kilomètre. */
  a: number;
  b: number;
  /** Négatif : la première est plus rapide sur ce kilomètre. */
  delta: number;
  hrA: number | null;
  hrB: number | null;
};

export type SplitComparison = {
  rows: SplitCompareRow[];
  /** Kilomètres où la première est plus rapide, plus lente, ou à moins de 3 secondes. */
  faster: number;
  slower: number;
  even: number;
  /** Kilomètres entiers de chaque séance : la comparaison s'arrête au plus court des deux. */
  kmA: number;
  kmB: number;
};

/** Sous cet écart, deux kilomètres sont dits « au même rythme ». */
const EVEN_SECONDS = 3;

/**
 * Kilomètre par kilomètre (31/12/2026) : les kilomètres entiers que les deux séances ont en commun, dans
 * l'ordre. Rien si l'une des deux n'a pas de détail gardé à l'import, ou pas un kilomètre entier.
 */
export function compareSplits(a: readonly Split[] | null, b: readonly Split[] | null): SplitComparison | null {
  const full = (list: readonly Split[] | null) => (list ?? []).filter((s) => s.meters >= 990 && s.seconds > 0);
  const fa = full(a);
  const fb = full(b);
  const count = Math.min(fa.length, fb.length);
  if (count === 0) return null;
  const rows = Array.from({ length: count }, (_, i): SplitCompareRow => {
    const x = fa[i]!;
    const y = fb[i]!;
    return { km: i + 1, a: x.seconds, b: y.seconds, delta: x.seconds - y.seconds, hrA: x.hr, hrB: y.hr };
  });
  return {
    rows,
    faster: rows.filter((r) => r.delta <= -EVEN_SECONDS).length,
    slower: rows.filter((r) => r.delta >= EVEN_SECONDS).length,
    even: rows.filter((r) => Math.abs(r.delta) < EVEN_SECONDS).length,
    kmA: fa.length,
    kmB: fb.length,
  };
}

/** « Plus rapide sur 4 des 6 kilomètres, plus lente sur 1, au même rythme sur 1. » */
export function splitSentence(c: SplitComparison): string {
  const total = c.rows.length;
  const km = (n: number) => `${n} kilomètre${n > 1 ? "s" : ""}`;
  if (c.faster === 0 && c.slower === 0) return `Au même rythme sur les ${km(total)} comparés.`;
  const parts = [
    c.faster ? `plus rapide sur ${c.faster}` : "",
    c.slower ? `plus lente sur ${c.slower}` : "",
    c.even ? `au même rythme sur ${c.even}` : "",
  ].filter(Boolean);
  const text = `La première est ${parts.join(", ")}, sur ${km(total)} comparé${total > 1 ? "s" : ""}.`;
  return c.kmA !== c.kmB ? `${text} La plus longue des deux continue au-delà.` : text;
}

export type CompareData = { a: Workout; b: Workout | null; choices: CompareChoice[]; splits: SplitComparison | null };

/** Les deux séances (faites) et les choix possibles pour la seconde ; null si la première n'existe pas. */
export async function loadCompare(db: Queryable, keyring: Keyring, aId: string, bId: string | null): Promise<CompareData | null> {
  const a = await getWorkout(db, aId);
  if (!a || a.status !== "done") return null;
  const [found, choices] = await Promise.all([bId && bId !== aId ? getWorkout(db, bId) : null, compareChoices(db, a)]);
  const b = found && found.status === "done" ? found : null;
  // Le détail (allure de chaque kilomètre) n'existe que pour les séances importées avec leurs heures.
  const [da, dbb] = b ? await Promise.all([readDetail(db, keyring, a.id), readDetail(db, keyring, b.id)]) : [null, null];
  return { a, b, choices, splits: b ? compareSplits(da?.splits ?? null, dbb?.splits ?? null) : null };
}
