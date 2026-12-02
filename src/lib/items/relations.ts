/**
 * Nature des liens entre éléments (colonne item_links.relation).
 *
 * Un lien est orienté (de → vers) ; chaque relation a donc deux libellés,
 * lu depuis l'élément de départ (`label`) ou depuis l'élément d'arrivée
 * (`inverse`). « related » est symétrique : il se lit pareil dans les deux sens
 * et la base le range toujours dans le même ordre (pas de doublon A–B / B–A).
 */
export const RELATIONS = {
  related: { label: "Lié à", inverse: "Lié à", symmetric: true },
  prepares: { label: "Prépare", inverse: "Préparé par", symmetric: false },
  follows_up: { label: "Fait suite à", inverse: "Suivi par", symmetric: false },
  created_from: { label: "Créé depuis", inverse: "A donné", symmetric: false },
  mentions: { label: "Mentionne", inverse: "Mentionné dans", symmetric: false },
  attached_to: { label: "Pièce jointe de", inverse: "A pour pièce jointe", symmetric: false },
  part_of: { label: "Fait partie de", inverse: "Contient", symmetric: false },
  paid_by: { label: "Payé par", inverse: "Paie", symmetric: false },
  involves: { label: "Concerne", inverse: "Concerné par", symmetric: false },
  // Tâche glissée dans un créneau de l'agenda (lot 1) : tâche → événement.
  planned_in: { label: "Planifiée dans", inverse: "Créneau de", symmetric: false },
  // Personne → organisation (lot 3, CRM), tenu à jour depuis l'organisation de sa fiche.
  member_of: { label: "Membre de", inverse: "A pour membre", symmetric: false },
} as const satisfies Record<string, { label: string; inverse: string; symmetric: boolean }>;

export type Relation = keyof typeof RELATIONS;

export const RELATION_IDS = Object.keys(RELATIONS) as [Relation, ...Relation[]];

export function isRelation(value: string): value is Relation {
  return Object.hasOwn(RELATIONS, value);
}

/** Libellé d'un lien vu depuis un élément : `outgoing` = il part de cet élément. */
export function relationLabel(relation: string, outgoing: boolean): string {
  if (!isRelation(relation)) return relation;
  return outgoing ? RELATIONS[relation].label : RELATIONS[relation].inverse;
}

/** Ordre de stockage d'un lien : les relations symétriques sont rangées (plus petit id d'abord). */
export function normalizeLink(fromId: string, toId: string, relation: Relation): { from: string; to: string } {
  if (RELATIONS[relation].symmetric && fromId > toId) return { from: toId, to: fromId };
  return { from: fromId, to: toId };
}
