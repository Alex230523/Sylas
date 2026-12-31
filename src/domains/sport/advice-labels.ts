/**
 * Historique du conseiller sport : les sortes et leurs libellés. Fichier sans dépendance (ni base, ni
 * chiffrement) : un composant du navigateur peut le lire sans embarquer le code du serveur.
 */
export const ADVICE_SOURCES = ["rule", "ai"] as const;
export const ADVICE_SCOPES = ["week", "gym", "run"] as const;
export const ADVICE_KINDS = ["text", "add", "move", "cancel", "load"] as const;
export const ADVICE_DECISIONS = ["read", "accepted", "refused"] as const;
export type AdviceSource = (typeof ADVICE_SOURCES)[number];
export type AdviceScope = (typeof ADVICE_SCOPES)[number];
export type AdviceKind = (typeof ADVICE_KINDS)[number];
export type AdviceDecision = (typeof ADVICE_DECISIONS)[number];

export const ADVICE_SCOPE_LABELS: Record<AdviceScope, string> = { week: "Semaine", gym: "Salle", run: "Course" };
export const ADVICE_SOURCE_LABELS: Record<AdviceSource, string> = { rule: "Règle", ai: "IA" };
export const ADVICE_KIND_LABELS: Record<AdviceKind, string> = {
  text: "Avis",
  add: "Ajouter",
  move: "Déplacer",
  cancel: "Annuler",
  load: "Charge",
};
export const ADVICE_DECISION_LABELS: Record<AdviceDecision, string> = { read: "Lu", accepted: "Accepté", refused: "Refusé" };
