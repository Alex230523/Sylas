/**
 * Catalogue des mesures (ADR 0058) : ce qu'une sorte de mesure EST, quelle que
 * soit la marque de l'appareil. Fonctions pures, sans dépendance à Node.
 *
 * Une sorte n'entre ici que si elle a un sens précis. Ne pas confondre :
 * - masse maigre (tout sauf la graisse), masse musculaire et masse musculaire
 *   squelettique : trois sortes ;
 * - masse minérale osseuse estimée par une balance et densité osseuse d'un
 *   examen médical (qui n'est pas ici) ;
 * - l'indice de graisse viscérale d'une marque et des kilos : il n'y a pas de
 *   conversion ;
 * - un pourcentage et une masse : jamais additionnés.
 *
 * Les bornes sont TECHNIQUES (une valeur hors bornes est une erreur d'unité ou
 * de saisie) : ce ne sont pas des seuils de santé.
 */
export type BloodPressure = { systolic: number; diastolic: number };
export type ObservationValue = number | BloodPressure;

export type MeasureNature = "measured" | "estimated" | "computed" | "proprietary";
export type MeasureFamily = "body" | "hydration" | "metabolism" | "cardio";
/** Comment plusieurs observations d'un même jour donnent la valeur du jour. Jamais de somme ici. */
export type DayAggregation = "last" | "mean";
export type Segment = "" | "left_arm" | "right_arm" | "left_leg" | "right_leg" | "trunk";
export const SEGMENTS: readonly Segment[] = ["", "left_arm", "right_arm", "left_leg", "right_leg", "trunk"];
/** Les membres, sans le corps entier. */
export const LIMBS = ["left_arm", "right_arm", "left_leg", "right_leg", "trunk"] as const satisfies readonly Segment[];
export const SEGMENT_LABELS: Record<Segment, string> = {
  "": "Corps entier",
  left_arm: "Bras gauche",
  right_arm: "Bras droit",
  left_leg: "Jambe gauche",
  right_leg: "Jambe droite",
  trunk: "Tronc",
};

export const OBSERVATION_KINDS = [
  "weight",
  "height",
  "bmi",
  "body_fat_pct",
  "lean_mass",
  "muscle_mass",
  "skeletal_muscle_mass",
  "visceral_fat_index",
  "bone_mineral_mass",
  "waist",
  "body_water_pct",
  "basal_metabolic_rate",
  "blood_pressure",
  "spo2",
  "respiratory_rate",
] as const;
export type ObservationKind = (typeof OBSERVATION_KINDS)[number];

export type MeasureDefinition = {
  kind: ObservationKind;
  label: string;
  family: MeasureFamily;
  /** Unité dans laquelle SYLAS garde la valeur. */
  unit: string;
  nature: MeasureNature;
  aggregation: DayAggregation;
  decimals: number;
  /** Bornes techniques, dans l'unité de SYLAS (pour une tension : chaque chiffre). */
  min: number;
  max: number;
  /** Vrai si une source déjà branchée peut la fournir ; faux : définie pour un import à venir, rien n'est affiché. */
  sourced: boolean;
  /** Affichée seulement si Alex le demande (indice propre à une marque). */
  hiddenByDefault?: boolean;
};

const def = (d: MeasureDefinition) => d;

export const MEASURES: Record<ObservationKind, MeasureDefinition> = {
  weight: def({
    kind: "weight",
    label: "Poids",
    family: "body",
    unit: "kg",
    nature: "measured",
    aggregation: "last",
    decimals: 1,
    min: 20,
    max: 400,
    sourced: true,
  }),
  height: def({
    kind: "height",
    label: "Taille",
    family: "body",
    unit: "cm",
    nature: "measured",
    aggregation: "last",
    decimals: 0,
    min: 50,
    max: 260,
    sourced: true,
  }),
  bmi: def({
    kind: "bmi",
    label: "IMC",
    family: "body",
    unit: "kg/m²",
    nature: "computed",
    aggregation: "last",
    decimals: 1,
    min: 8,
    max: 90,
    sourced: true,
  }),
  body_fat_pct: def({
    kind: "body_fat_pct",
    label: "Graisse corporelle",
    family: "body",
    unit: "%",
    nature: "estimated",
    aggregation: "last",
    decimals: 1,
    min: 2,
    max: 75,
    sourced: true,
  }),
  lean_mass: def({
    kind: "lean_mass",
    label: "Masse maigre",
    family: "body",
    unit: "kg",
    nature: "estimated",
    aggregation: "last",
    decimals: 1,
    min: 10,
    max: 250,
    sourced: true,
  }),
  muscle_mass: def({
    kind: "muscle_mass",
    label: "Masse musculaire",
    family: "body",
    unit: "kg",
    nature: "estimated",
    aggregation: "last",
    decimals: 1,
    min: 5,
    max: 200,
    sourced: false,
  }),
  skeletal_muscle_mass: def({
    kind: "skeletal_muscle_mass",
    label: "Masse musculaire squelettique",
    family: "body",
    unit: "kg",
    nature: "estimated",
    aggregation: "last",
    decimals: 1,
    min: 3,
    max: 120,
    sourced: false,
  }),
  visceral_fat_index: def({
    kind: "visceral_fat_index",
    label: "Graisse viscérale (indice de la marque)",
    family: "body",
    unit: "indice",
    nature: "proprietary",
    aggregation: "last",
    decimals: 0,
    min: 0,
    max: 60,
    sourced: false,
    hiddenByDefault: true,
  }),
  bone_mineral_mass: def({
    kind: "bone_mineral_mass",
    label: "Masse minérale osseuse (estimée)",
    family: "body",
    unit: "kg",
    nature: "estimated",
    aggregation: "last",
    decimals: 1,
    min: 0.5,
    max: 10,
    sourced: false,
  }),
  waist: def({
    kind: "waist",
    label: "Tour de taille",
    family: "body",
    unit: "cm",
    nature: "measured",
    aggregation: "last",
    decimals: 1,
    min: 30,
    max: 300,
    sourced: true,
  }),
  body_water_pct: def({
    kind: "body_water_pct",
    label: "Eau corporelle",
    family: "hydration",
    unit: "%",
    nature: "estimated",
    aggregation: "last",
    decimals: 1,
    min: 20,
    max: 85,
    sourced: false,
  }),
  basal_metabolic_rate: def({
    kind: "basal_metabolic_rate",
    label: "Métabolisme de base (estimé)",
    family: "metabolism",
    unit: "kcal/j",
    nature: "estimated",
    aggregation: "last",
    decimals: 0,
    min: 500,
    max: 5000,
    sourced: false,
  }),
  blood_pressure: def({
    kind: "blood_pressure",
    label: "Tension",
    family: "cardio",
    unit: "mmHg",
    nature: "measured",
    aggregation: "last",
    decimals: 0,
    min: 30,
    max: 300,
    sourced: true,
  }),
  spo2: def({
    kind: "spo2",
    label: "Saturation en oxygène (SpO₂)",
    family: "cardio",
    unit: "%",
    nature: "measured",
    aggregation: "mean",
    decimals: 0,
    min: 50,
    max: 100,
    sourced: true,
  }),
  respiratory_rate: def({
    kind: "respiratory_rate",
    label: "Fréquence respiratoire",
    family: "cardio",
    unit: "/min",
    nature: "measured",
    aggregation: "mean",
    decimals: 1,
    min: 3,
    max: 80,
    sourced: true,
  }),
};

export const NATURE_LABELS: Record<MeasureNature, string> = {
  measured: "mesure",
  estimated: "estimation",
  computed: "calcul",
  proprietary: "indice d'une marque",
};

export const isObservationKind = (value: string): value is ObservationKind => (OBSERVATION_KINDS as readonly string[]).includes(value);

export const isBloodPressure = (value: unknown): value is BloodPressure =>
  typeof value === "object" &&
  value !== null &&
  typeof (value as BloodPressure).systolic === "number" &&
  typeof (value as BloodPressure).diastolic === "number";

const inBounds = (d: MeasureDefinition, n: number) => Number.isFinite(n) && n >= d.min && n <= d.max;

/** Une valeur déjà dans l'unité de SYLAS est-elle techniquement possible pour cette sorte ? */
/** Une masse d'un seul membre est bien plus petite que celle du corps : en dessous de 200 g, c'est une erreur de colonne ou d'unité. */
export const LIMB_MASS_MIN_KG = 0.2;

/**
 * `segment` : pour un membre, la borne basse d'une masse est celle d'un membre
 * (un bras pèse quelques kilos), la borne haute reste celle du corps entier.
 */
export function isValidValue(kind: ObservationKind, value: unknown, segment: Segment = ""): value is ObservationValue {
  const d = MEASURES[kind];
  if (kind === "blood_pressure")
    return isBloodPressure(value) && inBounds(d, value.systolic) && inBounds(d, value.diastolic) && value.systolic > value.diastolic;
  if (typeof value !== "number") return false;
  if (segment !== "" && d.unit === "kg") return Number.isFinite(value) && value >= LIMB_MASS_MIN_KG && value <= d.max;
  return inBounds(d, value);
}

type Unit = string;
const MASS: Record<Unit, number> = { kg: 1, lb: 0.45359237, lbs: 0.45359237, g: 0.001 };
const LENGTH_CM: Record<Unit, number> = { cm: 1, m: 100, mm: 0.1, in: 2.54, ft: 30.48 };
const PRESSURE: Record<Unit, number> = { mmhg: 1, kpa: 7.50061683 };

/**
 * Convertit une quantité reçue vers l'unité de SYLAS. `null` quand l'unité
 * n'est pas connue pour cette sorte : une unité inconnue n'est JAMAIS prise
 * pour des kilos ou des pour cent.
 */
function convert(kind: Exclude<ObservationKind, "blood_pressure">, qty: number, units: string): number | null {
  const u = units.trim().toLowerCase();
  switch (MEASURES[kind].unit) {
    case "kg":
      return u in MASS ? qty * MASS[u]! : null;
    case "cm":
      return u in LENGTH_CM ? qty * LENGTH_CM[u]! : null;
    case "%":
      // Une fraction (0,18) n'est pas devinée : elle sort des bornes et l'observation est écartée.
      return u === "%" ? qty : null;
    case "kg/m²":
      return u === "count" || u === "" || u === "kg/m2" || u === "kg/m²" ? qty : null;
    case "/min":
      return u === "count/min" || u === "/min" || u === "brpm" ? qty : null;
    case "kcal/j":
      return u === "kcal" ? qty : u === "kj" ? qty / 4.184 : null;
    default:
      return u === "" || u === "count" ? qty : null;
  }
}

export function toCanonical(
  kind: Exclude<ObservationKind, "blood_pressure">,
  qty: number,
  units: string,
  segment: Segment = "",
): number | null {
  const value = convert(kind, qty, units);
  if (value === null) return null;
  const rounded = Math.round(value * 100) / 100;
  return isValidValue(kind, rounded, segment) ? rounded : null;
}

/** L'unité annoncée est-elle connue pour cette sorte ? (pour dire pourquoi un point a été écarté) */
export function acceptsUnit(kind: ObservationKind, units: string): boolean {
  return kind === "blood_pressure" ? units.trim().toLowerCase() in PRESSURE : convert(kind, 1, units) !== null;
}

/** Tension reçue (deux chiffres de la même prise) vers des mmHg ; `null` si l'unité est inconnue ou la prise incohérente. */
export function toBloodPressure(systolic: number, diastolic: number, units: string): BloodPressure | null {
  const factor = PRESSURE[units.trim().toLowerCase()];
  if (factor === undefined) return null;
  const value = { systolic: Math.round(systolic * factor), diastolic: Math.round(diastolic * factor) };
  return isValidValue("blood_pressure", value) ? value : null;
}

const formatters = new Map<number, Intl.NumberFormat>();
const numberFormat = (decimals: number) => {
  let f = formatters.get(decimals);
  if (!f) {
    f = new Intl.NumberFormat("fr-BE", { minimumFractionDigits: 0, maximumFractionDigits: decimals });
    formatters.set(decimals, f);
  }
  return f;
};

/** « 18,4 % », « 72,4 kg », « 124/79 mmHg ». */
export function formatObservation(kind: ObservationKind, value: ObservationValue): string {
  const d = MEASURES[kind];
  if (isBloodPressure(value)) return `${value.systolic}/${value.diastolic} ${d.unit}`;
  return `${numberFormat(d.decimals).format(value)} ${d.unit}`;
}

/** Écart entre deux valeurs : en POINTS pour un pourcentage (« +0,6 pt »), dans l'unité sinon. */
export function formatDelta(kind: Exclude<ObservationKind, "blood_pressure">, from: number, to: number): string {
  const d = MEASURES[kind];
  const delta = to - from;
  const sign = delta > 0 ? "+" : delta < 0 ? "−" : "";
  return `${sign}${numberFormat(d.decimals).format(Math.abs(delta))} ${d.unit === "%" ? "pt" : d.unit}`;
}

export type DayPoint<T = ObservationValue> = { day: string; value: T; count: number };

/**
 * Valeur du jour d'une sorte, depuis ses observations (triées ou non) : la
 * dernière du jour, ou la moyenne. Un jour sans observation n'existe pas dans
 * le résultat (jamais de zéro). Une tension ne se moyenne pas : la dernière
 * prise du jour, ses deux chiffres ensemble.
 */
export function dailyValues(
  kind: ObservationKind,
  observations: readonly { measuredAt: Date; day: string; value: ObservationValue }[],
): DayPoint[] {
  const byDay = new Map<string, { measuredAt: Date; value: ObservationValue }[]>();
  for (const o of observations) {
    const list = byDay.get(o.day) ?? [];
    list.push(o);
    byDay.set(o.day, list);
  }
  const d = MEASURES[kind];
  return [...byDay.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([day, list]) => {
      const sorted = [...list].sort((a, b) => a.measuredAt.getTime() - b.measuredAt.getTime());
      const last = sorted.at(-1)!.value;
      if (d.aggregation === "mean" && sorted.every((o) => typeof o.value === "number")) {
        const mean = sorted.reduce((n, o) => n + (o.value as number), 0) / sorted.length;
        return { day, value: Math.round(mean * 100) / 100, count: sorted.length };
      }
      return { day, value: last, count: sorted.length };
    });
}

/** Sortes qu'Alex peut saisir à la main : celles qui se lisent sur un appareil ou un mètre ruban. L'IMC se calcule, il ne se saisit pas. */
export const MANUAL_KINDS = [
  "weight",
  "body_fat_pct",
  "lean_mass",
  "waist",
  "height",
  "blood_pressure",
  "spo2",
  "respiratory_rate",
] as const;
export type ManualKind = (typeof MANUAL_KINDS)[number];

export type PeriodComparison = { current: { mean: number; days: number }; previous: { mean: number; days: number } };

/** Sous ce nombre de jours mesurés dans l'une des deux périodes, pas de comparaison : elle ne dirait rien. */
export const MIN_DAYS_TO_COMPARE = 3;

/**
 * Moyenne des jours mesurés d'une période (`from` à `to` inclus) et de la
 * période de même longueur juste avant. `null` si l'une des deux a trop peu de
 * jours mesurés. Les jours sans mesure ne comptent pas (jamais de zéro).
 */
export function comparePeriods(
  points: readonly { day: string; value: number }[],
  previousFrom: string,
  from: string,
  to: string,
): PeriodComparison | null {
  const mean = (values: number[]) => values.reduce((a, b) => a + b, 0) / values.length;
  const current = points.filter((p) => p.day >= from && p.day <= to).map((p) => p.value);
  const previous = points.filter((p) => p.day >= previousFrom && p.day < from).map((p) => p.value);
  if (current.length < MIN_DAYS_TO_COMPARE || previous.length < MIN_DAYS_TO_COMPARE) return null;
  return { current: { mean: mean(current), days: current.length }, previous: { mean: mean(previous), days: previous.length } };
}

/**
 * Comme `comparePeriods`, pour une mesure qui s'additionne au fil de la journée
 * (pas, énergie active) : le total d'aujourd'hui, encore partiel, ne compte pas.
 */
export function compareFullDays(
  points: readonly { day: string; value: number }[],
  previousFrom: string,
  from: string,
  to: string,
  today: string,
): PeriodComparison | null {
  return comparePeriods(
    points.filter((p) => p.day < today),
    previousFrom,
    from,
    to,
  );
}

/**
 * Les mesures qu'une balance à électrodes donne aussi par membre : une masse ou
 * un pourcentage de graisse, de muscle ou de masse maigre. Un poids, une taille
 * ou un IMC « du bras gauche » n'existent pas.
 */
export const LIMB_KINDS = [
  "body_fat_pct",
  "lean_mass",
  "muscle_mass",
  "skeletal_muscle_mass",
] as const satisfies readonly ObservationKind[];
export const isLimbKind = (kind: ObservationKind): boolean => (LIMB_KINDS as readonly ObservationKind[]).includes(kind);

export type LimbCell = { value: number; day: string };
export type LimbTable = { kinds: ObservationKind[]; rows: { segment: Segment; cells: (LimbCell | null)[] }[] };

/**
 * La dernière valeur de chaque mesure pour chaque membre, depuis des
 * observations (triées ou non). Une case sans valeur reste vide : rien n'est
 * déduit du corps entier ni d'un autre membre. `null` s'il n'y a aucune mesure
 * par membre. Fonction pure.
 */
export function limbTable(
  observations: readonly { kind: ObservationKind; segment: Segment; measuredAt: Date; day: string; value: ObservationValue }[],
): LimbTable | null {
  const latest = new Map<string, { at: number; cell: LimbCell }>();
  for (const o of observations) {
    if (o.segment === "" || typeof o.value !== "number") continue;
    const key = `${o.kind}|${o.segment}`;
    const at = o.measuredAt.getTime();
    if (!latest.has(key) || latest.get(key)!.at < at) latest.set(key, { at, cell: { value: o.value, day: o.day } });
  }
  if (!latest.size) return null;
  const kinds = OBSERVATION_KINDS.filter((kind) => LIMBS.some((segment) => latest.has(`${kind}|${segment}`)));
  return {
    kinds,
    rows: LIMBS.map((segment) => ({ segment, cells: kinds.map((kind) => latest.get(`${kind}|${segment}`)?.cell ?? null) })),
  };
}
