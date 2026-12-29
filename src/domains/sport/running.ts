import { z } from "zod";

/**
 * Modèles de sortie de course (plan unique 42), fonctions pures : les blocs
 * d'une sortie (durée ou distance, allure, répétitions, récupération), les
 * quatre modèles de départ et leur écriture en une ligne.
 *
 * Les modèles de départ ne sont pas semés en base : Alex les crée d'un geste,
 * puis les ajuste. Une base neuve ne contient donc aucune sortie inventée.
 */

export const RUN_KINDS = { easy: "Footing", intervals: "Fractionné", tempo: "Tempo", long: "Sortie longue" } as const;
export type RunKind = keyof typeof RUN_KINDS;
export const RUN_KIND_IDS = Object.keys(RUN_KINDS) as [RunKind, ...RunKind[]];

export const BLOCK_KINDS = { warmup: "Échauffement", main: "Corps de séance", cooldown: "Retour au calme" } as const;
export type BlockKind = keyof typeof BLOCK_KINDS;
export const BLOCK_KIND_IDS = Object.keys(BLOCK_KINDS) as [BlockKind, ...BlockKind[]];

export const INTENSITIES = { easy: "facile", steady: "allure régulière", tempo: "allure seuil", hard: "rapide" } as const;
export type Intensity = keyof typeof INTENSITIES;
export const INTENSITY_IDS = Object.keys(INTENSITIES) as [Intensity, ...Intensity[]];

/** Une portion d'effort mesurée en durée (secondes) OU en distance (mètres), jamais les deux. */
export const effortSchema = z.object({
  unit: z.enum(["seconds", "meters"]),
  value: z.number().int().min(1).max(100_000),
});
export type Effort = z.infer<typeof effortSchema>;

export const runBlockSchema = z.object({
  kind: z.enum(BLOCK_KIND_IDS),
  repeats: z.number().int().min(1).max(50).default(1),
  effort: effortSchema,
  intensity: z.enum(INTENSITY_IDS).default("easy"),
  /** Récupération entre deux répétitions (sans objet pour une seule). */
  recovery: effortSchema.nullish().transform((v) => v ?? null),
});
export type RunBlock = z.infer<typeof runBlockSchema>;

export const runBlocksSchema = z
  .array(runBlockSchema)
  .min(1, "au moins un bloc")
  .max(20)
  .refine((blocks) => blocks.every((b) => b.repeats > 1 || b.recovery === null), {
    message: "une récupération n'a de sens qu'entre deux répétitions",
  });

const minutes = (n: number) => ({ unit: "seconds" as const, value: n * 60 });
const meters = (n: number) => ({ unit: "meters" as const, value: n });

/** Les quatre modèles de départ, à créer d'un geste puis à ajuster. */
export const RUN_PRESETS: Record<RunKind, RunBlock[]> = {
  easy: [{ kind: "main", repeats: 1, effort: minutes(40), intensity: "easy", recovery: null }],
  intervals: [
    { kind: "warmup", repeats: 1, effort: minutes(15), intensity: "easy", recovery: null },
    { kind: "main", repeats: 6, effort: meters(400), intensity: "hard", recovery: { unit: "seconds", value: 90 } },
    { kind: "cooldown", repeats: 1, effort: minutes(10), intensity: "easy", recovery: null },
  ],
  tempo: [
    { kind: "warmup", repeats: 1, effort: minutes(15), intensity: "easy", recovery: null },
    { kind: "main", repeats: 1, effort: minutes(20), intensity: "tempo", recovery: null },
    { kind: "cooldown", repeats: 1, effort: minutes(10), intensity: "easy", recovery: null },
  ],
  long: [{ kind: "main", repeats: 1, effort: minutes(90), intensity: "easy", recovery: null }],
};

const number = (n: number, digits = 1) => n.toLocaleString("fr-BE", { maximumFractionDigits: digits });

/** « 15 min », « 1 h 30 », « 90 s », « 400 m », « 12 km ». */
export function formatEffort(e: Effort): string {
  if (e.unit === "meters") return e.value >= 1000 ? `${number(e.value / 1000, 2)} km` : `${e.value} m`;
  if (e.value < 60 || e.value % 60)
    return e.value < 60 ? `${e.value} s` : `${Math.floor(e.value / 60)} min ${String(e.value % 60).padStart(2, "0")}`;
  const total = e.value / 60;
  if (total < 60) return `${total} min`;
  const h = Math.floor(total / 60);
  const m = total % 60;
  return m ? `${h} h ${String(m).padStart(2, "0")}` : `${h} h`;
}

/** « 6 × 400 m rapide, récup 1 min 30 », « Échauffement 15 min facile ». */
export function formatBlock(b: RunBlock): string {
  const body = `${b.repeats > 1 ? `${b.repeats} × ` : ""}${formatEffort(b.effort)} ${INTENSITIES[b.intensity]}`;
  const recovery = b.recovery ? `, récup ${formatEffort(b.recovery)}` : "";
  return b.kind === "main" ? `${body}${recovery}` : `${BLOCK_KINDS[b.kind]} ${body}${recovery}`;
}

export const formatBlocks = (blocks: readonly RunBlock[]) => blocks.map(formatBlock).join(" · ");

/**
 * Ce que la sortie demande au total, par unité : une durée et une distance
 * connues séparément (« 6 × 400 m » donne 2,4 km, ses récupérations du
 * temps). On ne convertit jamais l'une en l'autre : l'allure n'est pas connue.
 */
export function runTotals(blocks: readonly RunBlock[]): { seconds: number; meters: number } {
  let seconds = 0;
  let metersTotal = 0;
  for (const b of blocks) {
    const effort = b.effort.value * b.repeats;
    if (b.effort.unit === "seconds") seconds += effort;
    else metersTotal += effort;
    if (b.recovery && b.repeats > 1) {
      const rec = b.recovery.value * (b.repeats - 1);
      if (b.recovery.unit === "seconds") seconds += rec;
      else metersTotal += rec;
    }
  }
  return { seconds, meters: metersTotal };
}

export function formatTotals(blocks: readonly RunBlock[]): string {
  const t = runTotals(blocks);
  return [
    t.seconds ? formatEffort({ unit: "seconds", value: t.seconds }) : null,
    t.meters ? formatEffort({ unit: "meters", value: t.meters }) : null,
  ]
    .filter(Boolean)
    .join(" + ");
}

/**
 * Durée à réserver dans l'agenda : le temps connu, plus la distance à une
 * allure prudente de 7 min/km (une estimation pour le créneau, jamais un
 * chiffre montré comme une mesure), arrondie au quart d'heure supérieur.
 */
export function suggestedMinutes(blocks: readonly RunBlock[]): number {
  const t = runTotals(blocks);
  const estimate = t.seconds / 60 + (t.meters / 1000) * 7;
  return Math.min(720, Math.max(15, Math.ceil(estimate / 15) * 15));
}

// ── Planification ──────────────────────────────────────────────────────

export const PLAN_SECTIONS = { salle: "Salle", course: "Course", calisthenie: "Calisthénie", trek: "Trek", autres: "Autres" } as const;
export type PlanSection = keyof typeof PLAN_SECTIONS;
export const PLAN_SECTION_IDS = Object.keys(PLAN_SECTIONS) as [PlanSection, ...PlanSection[]];

/**
 * Le titre envoyé à Apple Calendar : la section et la sorte de sortie, rien
 * de plus. Le nom d'une séance type, ses exercices et ses charges restent
 * dans SYLAS : un calendrier iCloud se partage, se lit sur une montre ou un
 * écran verrouillé.
 */
export function agendaTitle(section: PlanSection, runKind: RunKind | null): string {
  if (section === "course") return runKind ? `Course — ${RUN_KINDS[runKind].toLowerCase()}` : "Course";
  if (section === "salle") return "Salle";
  if (section === "calisthenie") return "Calisthénie";
  if (section === "trek") return "Trek";
  return "Sport";
}
