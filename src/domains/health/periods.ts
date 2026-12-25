import { addDays, daysBetween } from "@/lib/time";

/**
 * La période des courbes de Santé › Mesures : une durée courante (7, 30, 90 jours,
 * 1 an), tout l'historique, ou deux dates choisies. Pur : aucune lecture.
 */
export const PRESET_DAYS = { "7": 7, "30": 30, "90": 90, "365": 365 } as const;
export type PresetKey = keyof typeof PRESET_DAYS;
/** Cinq ans : au-delà, la page déchiffrerait trop de lignes d'un coup. */
export const MAX_PERIOD_DAYS = 1830;

export type ChartPeriod = {
  key: PresetKey | "tout" | "dates";
  from: string;
  to: string;
  days: number;
  /** Début de la période d'avant, de même durée ; `null` quand il n'y a rien à comparer (tout l'historique). */
  previousFrom: string | null;
  /** `true` quand tout l'historique dépasse la limite et que seul le plus récent est montré. */
  capped: boolean;
};

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
function isDay(value: string | undefined): value is string {
  if (!value || !ISO_DAY.test(value)) return false;
  try {
    // Un 31 février est refusé, qu'il soit rejeté ou reporté au mois suivant.
    return addDays(value, 0) === value;
  } catch {
    return false;
  }
}

/**
 * Une demande illisible (dates inversées, dans le futur, trop longues) retombe
 * sur 30 jours plutôt que d'afficher une période qu'Alex n'a pas choisie.
 */
export function resolvePeriod(
  query: { periode?: unknown; du?: unknown; au?: unknown },
  today: string,
  earliest: string | null,
): ChartPeriod {
  // Un paramètre répété dans l'adresse arrive en liste : seul un texte simple est lu.
  const text = (value: unknown) => (typeof value === "string" ? value : undefined);
  const asked = { periode: text(query.periode), du: text(query.du), au: text(query.au) };
  const preset = (key: PresetKey): ChartPeriod => {
    const days = PRESET_DAYS[key];
    const from = addDays(today, -(days - 1));
    return { key, from, to: today, days, previousFrom: addDays(from, -days), capped: false };
  };
  if (asked.periode === "tout") {
    if (!earliest || earliest > today) return preset("30");
    const oldest = addDays(today, -(MAX_PERIOD_DAYS - 1));
    const from = earliest < oldest ? oldest : earliest;
    return { key: "tout", from, to: today, days: daysBetween(from, today) + 1, previousFrom: null, capped: earliest < oldest };
  }
  if (isDay(asked.du) && isDay(asked.au) && asked.du <= asked.au && asked.au <= today) {
    const days = daysBetween(asked.du, asked.au) + 1;
    if (days <= MAX_PERIOD_DAYS)
      return { key: "dates", from: asked.du, to: asked.au, days, previousFrom: addDays(asked.du, -days), capped: false };
  }
  return preset(asked.periode && asked.periode in PRESET_DAYS ? (asked.periode as PresetKey) : "30");
}
