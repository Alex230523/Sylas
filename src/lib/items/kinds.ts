/**
 * Types d'éléments connus de SYLAS (colonne items.kind).
 *
 * La liste couvre tous les modules du plan directeur, même ceux qui ne sont
 * pas encore construits : un lien peut ainsi viser un type futur sans
 * migration. Un module qui crée un nouveau type l'ajoute ici.
 */
export const ITEM_KINDS = {
  task: { label: "Tâche", module: "taches" },
  project: { label: "Projet", module: "taches" },
  event: { label: "Événement", module: "agenda" },
  mail: { label: "Mail", module: "mails" },
  // Colis repéré dans un mail de commande ou d'expédition (lot 2, « Colis et retours »).
  parcel: { label: "Colis", module: "mails" },
  person: { label: "Personne", module: "crm" },
  organization: { label: "Organisation", module: "crm" },
  note: { label: "Note", module: "notes" },
  document: { label: "Document", module: "documents" },
  transaction: { label: "Transaction", module: "finances" },
  subscription: { label: "Abonnement", module: "finances" },
  // Bien immobilier possédé, loué ou à l'étude (27 décembre 2026, ADR 0068).
  property: { label: "Bien immobilier", module: "finances" },
  // Problème ou travaux sur un bien (ADR 0070).
  property_issue: { label: "Problème d'un bien", module: "finances" },
  workout: { label: "Séance", module: "sport" },
  // Trek de plusieurs jours (17 décembre 2026) : ses jours sont des séances.
  trek: { label: "Trek", module: "sport" },
  health_record: { label: "Santé", module: "sante" },
  journal_entry: { label: "Journal", module: "journal" },
  trip: { label: "Voyage", module: "voyages" },
  place: { label: "Lieu", module: "voyages" },
  ticket: { label: "Billet", module: "hall-of-fame" },
  trophy: { label: "Trophée", module: "hall-of-fame" },
  goal: { label: "Objectif", module: "hall-of-fame" },
  // Compétence ou domaine de connaissance à apprendre (ADR 0075).
  learning: { label: "Apprentissage", module: "hall-of-fame" },
  // Objectif de carrière, dans le cadre d'un projet ou de l'emploi (ADR 0076).
  career_goal: { label: "Objectif de carrière", module: "hall-of-fame" },
  // Objectif de finance : épargne, apport, patrimoine, budget (ADR 0077).
  finance_goal: { label: "Objectif de finance", module: "hall-of-fame" },
  homestead_item: { label: "Homestead", module: "homestead" },
  // Lot 7 · plante du potager et annonce de terrain (ADR 0033), citation (notes, ADR 0032).
  plant: { label: "Plante", module: "homestead" },
  land_listing: { label: "Terrain", module: "homestead" },
  // Lot 11 · trouvaille du Homestead : équipement, idée ou lien utile (ADR 0038).
  homestead_find: { label: "Trouvaille", module: "homestead" },
  quote: { label: "Citation", module: "notes" },
  object: { label: "Objet", module: "inventaire" },
  book: { label: "Livre", module: "inventaire" },
  // Lot 8 · une envie de la wishlist (ADR 0034).
  wish: { label: "Envie", module: "inventaire" },
  // Consommable suivi (30/12/2026) : ce qu'on rachète quand il n'en reste presque plus.
  consumable: { label: "Consommable", module: "inventaire" },
  app_task: { label: "Tâche d'app", module: "mega-hub" },
  app_request: { label: "Demande utilisateur", module: "mega-hub" },
} as const satisfies Record<string, { label: string; module: string }>;

export type ItemKind = keyof typeof ITEM_KINDS;

export function isItemKind(value: string): value is ItemKind {
  return Object.hasOwn(ITEM_KINDS, value);
}

export function kindLabel(kind: string): string {
  return isItemKind(kind) ? ITEM_KINDS[kind].label : kind;
}

export const ITEM_KIND_IDS = Object.keys(ITEM_KINDS) as [ItemKind, ...ItemKind[]];
