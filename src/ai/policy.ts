import { MODELS, PURPOSES, type Purpose } from "./models";

/**
 * Politique des données et routage de l'IA (lot 18, ADR 0048) — fichier pur.
 *
 * Ce qui part chez un fournisseur se décide par CATÉGORIE DE DONNÉES, pas
 * par le masquage (qui n'est pas une anonymisation) :
 * - `publique` : rien de personnel (titre d'un livre, annonce immobilière) ;
 * - `personnelle` : ce qu'Alex écrit sur lui (tâches, notes, agenda, captures) ;
 * - `tiers` : ce qui vient d'autres personnes ou les concerne (mails, documents, contacts) ;
 * - `finances` : transactions, dépenses.
 * - `sante` (30/12/2026, ADR 0079) : séances, séries, objectifs, forme du jour, sommeil. Aucun fournisseur ne la
 *   reçoit par défaut : Alex la coche lui-même, pour un fournisseur, dans Réglages › IA. Le reste de la santé
 *   (traitements, examens, documents médicaux) n'est envoyé par aucun usage (ADR 0024).
 *
 * Chaque usage déclare ses catégories ; chaque fournisseur, celles qu'il peut
 * recevoir. Un fournisseur qui se sert des données pour entraîner ses modèles
 * (l'offre gratuite de Gemini, par exemple) ne reçoit jamais que `publique`.
 */
export const DATA_CATEGORIES = ["publique", "personnelle", "tiers", "finances", "sante"] as const;
export type DataCategory = (typeof DATA_CATEGORIES)[number];
export const CATEGORY_LABELS: Record<DataCategory, string> = {
  publique: "Publiques",
  personnelle: "Personnelles",
  tiers: "De tiers (mails, documents)",
  finances: "Finances",
  sante: "Sport et forme (séances, cardio et notes de séance, sommeil, forme du jour)",
};

export const PROVIDER_IDS = ["anthropic", "ollama"] as const;
export type ProviderId = (typeof PROVIDER_IDS)[number];

export type ProviderDefinition = {
  label: string;
  /** Sur une machine d'Alex : rien ne quitte son réseau, rien n'est facturé. */
  local: boolean;
  /** Le fournisseur se sert des données pour entraîner ses modèles : `publique` seulement, quoi qu'on règle. */
  trainsOnData: boolean;
};
export const PROVIDERS: Record<ProviderId, ProviderDefinition> = {
  anthropic: { label: "Claude (Anthropic)", local: false, trainsOnData: false },
  ollama: { label: "Ollama (local)", local: true, trainsOnData: false },
};

/** Ce que chaque usage envoie. Un usage oublié ici ne compile pas. */
export const PURPOSE_DATA: Record<Purpose, readonly DataCategory[]> = {
  tri: ["tiers"],
  captures: ["personnelle"],
  digest: ["tiers"],
  evaluation: ["tiers"],
  brouillon: ["tiers", "personnelle"],
  briefing: ["personnelle", "tiers"],
  revue: ["personnelle", "tiers", "finances"],
  "point-hebdo": ["tiers"],
  assistant: ["personnelle", "tiers"],
  message: ["tiers"],
  transactions: ["finances"],
  reservations: ["tiers"],
  carnet: ["personnelle", "finances"],
  "idee-du-mois": ["personnelle"],
  recap: ["personnelle"],
  "compte-rendu": ["personnelle", "tiers"],
  terrains: ["publique"],
  trouvailles: ["personnelle"],
  genres: ["publique"],
  depot: ["personnelle"],
  documents: ["personnelle", "tiers"],
  ticket: ["personnelle", "tiers"],
  synonymes: ["personnelle", "tiers"],
  redaction: ["personnelle", "tiers"],
  "conseil-sport": ["personnelle", "sante"],
};

export type ProviderSettings = { id: ProviderId; enabled: boolean; categories: DataCategory[]; baseUrl: string | null };
export type Target = { provider: ProviderId; model: string };
export type Route = { primary: Target; fallback: Target | null };

/** La route par défaut d'un usage : son modèle Claude, sans secours. C'est le comportement d'avant le lot 18. */
export function defaultRoute(purpose: Purpose): Route {
  return { primary: { provider: "anthropic", model: PURPOSES[purpose].model }, fallback: null };
}

/** Les catégories qu'un fournisseur peut recevoir, après la règle des fournisseurs qui entraînent sur les données. */
export function effectiveCategories(settings: ProviderSettings, definition: ProviderDefinition = PROVIDERS[settings.id]): DataCategory[] {
  if (definition.trainsOnData) return settings.categories.filter((c) => c === "publique");
  return settings.categories;
}

export type Refusal = { target: Target; reason: string };

/** Un fournisseur peut-il recevoir ce qu'envoie cet usage ? Sinon, pourquoi. */
export function checkTarget(purpose: Purpose, target: Target, providers: readonly ProviderSettings[]): Refusal | null {
  const settings = providers.find((p) => p.id === target.provider);
  if (!settings?.enabled) return { target, reason: `${PROVIDERS[target.provider].label} n'est pas activé` };
  if (target.provider === "ollama" && !settings.baseUrl) return { target, reason: "adresse d'Ollama absente" };
  const allowed = effectiveCategories(settings);
  const missing = PURPOSE_DATA[purpose].filter((c) => !allowed.includes(c));
  if (missing.length) {
    return {
      target,
      reason: `${PROVIDERS[target.provider].label} ne reçoit pas les données ${missing.map((c) => CATEGORY_LABELS[c].toLowerCase()).join(", ")}`,
    };
  }
  return null;
}

/** Les cibles à essayer, dans l'ordre, et celles que la politique écarte. */
export function plan(purpose: Purpose, route: Route, providers: readonly ProviderSettings[]): { targets: Target[]; refused: Refusal[] } {
  const targets: Target[] = [];
  const refused: Refusal[] = [];
  for (const target of [route.primary, route.fallback]) {
    if (!target) continue;
    const refusal = checkTarget(purpose, target, providers);
    if (refusal) refused.push(refusal);
    else targets.push(target);
  }
  return { targets, refused };
}

/** Une cible écrite « fournisseur:modèle » (formulaires, script d'évaluation). */
export function parseTarget(value: string): Target | null {
  const at = value.indexOf(":");
  if (at < 0) return null;
  const provider = value.slice(0, at);
  const model = value.slice(at + 1).trim();
  if (!(PROVIDER_IDS as readonly string[]).includes(provider) || !model || model.length > 100) return null;
  if (provider === "anthropic" && !(Object.values(MODELS) as string[]).includes(model)) return null;
  if (provider === "ollama" && !/^[A-Za-z0-9._:/-]+$/.test(model)) return null;
  return { provider: provider as ProviderId, model };
}

export const targetKey = (t: Target) => `${t.provider}:${t.model}`;
