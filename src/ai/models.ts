/**
 * Modèles Claude utilisés par SYLAS, réglages par usage et grille de prix (ADR 0017).
 *
 * Chaque appel déclare un USAGE (tri, briefing…) : l'usage fixe le modèle,
 * l'effort et la réflexion. Changer de modèle pour un usage se fait ici, et
 * seulement après le jeu de test du tri (npm run ai:eval) pour le tri.
 *
 * Prix publics d'Anthropic en dollars US par million de jetons, relevés le
 * 15 décembre 2026 (https://platform.claude.com/docs/en/about-claude/pricing).
 * Depuis le lot 13, la grille qui fait foi est en base (ai_model_prices,
 * modifiable dans Réglages › Budget) ; celle-ci sert de secours et de valeur
 * de départ, pour qu'un changement de prix ne demande pas de toucher au code.
 * La réflexion du modèle est facturée comme des jetons de sortie ; elle est
 * comptée dans `output_tokens` par l'API, donc ici aussi.
 */
export const MODELS = {
  haiku: "claude-haiku-5-5",
  sonnet: "claude-sonnet-5-5",
  opus: "claude-opus-5-5",
} as const;

export type ModelId = (typeof MODELS)[keyof typeof MODELS];

export type Effort = "low" | "medium" | "high";

export type Price = { input: number; output: number; cacheWrite: number; cacheRead: number };
export type ModelPrice = { base: Price; long?: { above: number; price: Price } };
/** Grille de prix : modèle → prix. Celle de la base, complétée par DEFAULT_PRICES. */
export type PriceGrid = Record<string, ModelPrice>;

export const DEFAULT_PRICES: Record<ModelId, ModelPrice> = {
  // Haiku 5.5 : prix plus élevé au-delà de 100 000 jetons d'entrée (cache compris).
  "claude-haiku-5-5": {
    base: { input: 0.1, output: 0.5, cacheWrite: 0.125, cacheRead: 0.01 },
    long: { above: 100_000, price: { input: 0.5, output: 2.5, cacheWrite: 0.625, cacheRead: 0.05 } },
  },
  "claude-sonnet-5-5": { base: { input: 2, output: 10, cacheWrite: 2.5, cacheRead: 0.1 } },
  "claude-opus-5-5": { base: { input: 4, output: 20, cacheWrite: 5, cacheRead: 0.2 } },
};

export type Usage = { inputTokens: number; outputTokens: number; cacheReadTokens: number; cacheWriteTokens: number };

export function isKnownModel(model: string): model is ModelId {
  return Object.hasOwn(DEFAULT_PRICES, model);
}

/** Coût d'un appel en dollars US. Un modèle inconnu est compté au prix d'Opus (prudence). */
export function costUsd(model: string, usage: Usage, prices: PriceGrid = DEFAULT_PRICES): number {
  const grid = (Object.hasOwn(prices, model) ? prices[model] : undefined) ?? prices[MODELS.opus] ?? DEFAULT_PRICES[MODELS.opus];
  const prompt = usage.inputTokens + usage.cacheReadTokens + usage.cacheWriteTokens;
  const price = grid.long && prompt > grid.long.above ? grid.long.price : grid.base;
  const total =
    usage.inputTokens * price.input +
    usage.outputTokens * price.output +
    usage.cacheReadTokens * price.cacheRead +
    usage.cacheWriteTokens * price.cacheWrite;
  return Math.round((total / 1_000_000) * 1e6) / 1e6;
}

/** Coût maximal d'un appel avant de l'envoyer : entrée estimée et sortie au plafond `maxTokens`. */
export function worstCaseCostUsd(
  model: string,
  estimatedInputTokens: number,
  maxTokens: number,
  prices: PriceGrid = DEFAULT_PRICES,
): number {
  return costUsd(model, { inputTokens: estimatedInputTokens, outputTokens: maxTokens, cacheReadTokens: 0, cacheWriteTokens: 0 }, prices);
}

/**
 * Estimation grossière du nombre de jetons d'un texte (environ 3 caractères
 * par jeton en français, arrondi vers le haut) : sert seulement au contrôle
 * du budget AVANT l'appel ; le coût réel vient de la réponse de l'API.
 */
export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 3);
}

/**
 * Réflexion du modèle par famille : Haiku peut la couper ; Sonnet 5.5 ne le
 * peut pas, mais `between_tools` supprime la réflexion avant la réponse (elle
 * ne reste qu'entre deux appels d'outils) ; Opus 5.5 réfléchit toujours.
 */
export function thinkingFor(model: ModelId): { type: "disabled" | "between_tools" | "adaptive" } {
  if (model === MODELS.haiku) return { type: "disabled" };
  if (model === MODELS.sonnet) return { type: "between_tools" };
  return { type: "adaptive" };
}

export const PURPOSES = {
  tri: { label: "Tri des mails", model: MODELS.haiku, effort: "low" },
  captures: { label: "Tri des captures", model: MODELS.haiku, effort: "low" },
  digest: { label: "Digest des newsletters", model: MODELS.haiku, effort: "low" },
  evaluation: { label: "Jeu de test du tri", model: MODELS.haiku, effort: "low" },
  brouillon: { label: "Brouillons de réponse", model: MODELS.sonnet, effort: "low" },
  briefing: { label: "Briefing du matin", model: MODELS.sonnet, effort: "low" },
  revue: { label: "Revue du dimanche", model: MODELS.sonnet, effort: "low" },
  "point-hebdo": { label: "Point hebdo du méga hub", model: MODELS.sonnet, effort: "low" },
  assistant: { label: "Assistant (chat, Siri)", model: MODELS.sonnet, effort: "medium" },
  message: { label: "Messages proposés (CRM)", model: MODELS.sonnet, effort: "low" },
  transactions: { label: "Classement des transactions", model: MODELS.haiku, effort: "low" },
  reservations: { label: "Lecture des réservations", model: MODELS.haiku, effort: "low" },
  carnet: { label: "Carnet de voyage", model: MODELS.sonnet, effort: "low" },
  "idee-du-mois": { label: "Idée du mois", model: MODELS.haiku, effort: "low" },
  recap: { label: "Récap de l'année", model: MODELS.sonnet, effort: "low" },
  "compte-rendu": { label: "Compte rendu de réunion", model: MODELS.sonnet, effort: "low" },
  terrains: { label: "Annonces de terrain", model: MODELS.haiku, effort: "low" },
  trouvailles: { label: "Rangement des trouvailles", model: MODELS.haiku, effort: "low" },
  genres: { label: "Genre des livres", model: MODELS.haiku, effort: "low" },
  depot: { label: "Tri d'un dépôt", model: MODELS.haiku, effort: "low" },
  documents: { label: "Lecture des documents déposés", model: MODELS.haiku, effort: "low" },
  // 30/12/2026 : le ticket ou la facture d'un objet de l'inventaire, à la demande d'Alex.
  ticket: { label: "Ticket d'achat d'un objet", model: MODELS.haiku, effort: "low" },
  synonymes: { label: "Synonymes (assistant de rédaction)", model: MODELS.haiku, effort: "low" },
  redaction: { label: "Assistant de rédaction", model: MODELS.sonnet, effort: "low" },
  // 30/12/2026 (ADR 0079) : le conseil sport écrit par l'IA, à la demande d'Alex seulement.
  "conseil-sport": { label: "Conseil sport", model: MODELS.sonnet, effort: "low" },
} as const satisfies Record<string, { label: string; model: ModelId; effort: Effort }>;

export type Purpose = keyof typeof PURPOSES;

export function isPurpose(value: string): value is Purpose {
  return Object.hasOwn(PURPOSES, value);
}

export function purposeLabel(value: string): string {
  return isPurpose(value) ? PURPOSES[value].label : value;
}
