/**
 * Catalogues des contacts sans dépendance à la base (Communication V7) : importables par l'interface (composants
 * client) comme par le cœur. `identities.ts` et `directory.ts` les réexportent.
 */
export const PLATFORMS = [
  "linkedin",
  "instagram",
  "facebook",
  "whatsapp",
  "messenger",
  "slack",
  "teams",
  "x",
  "tiktok",
  "snapchat",
  "discord",
  "telegram",
  "strava",
] as const;
export type IdentityPlatform = (typeof PLATFORMS)[number];

export const ORGANIZATION_PROJECT_RELATIONS = [
  "partenaire",
  "fournisseur",
  "sponsor",
  "organisme-subsidiant",
  "financeur",
  "donateur",
  "client",
  "prospect",
  "prestataire",
  "membre",
  "administrateur",
  "employeur",
  "candidature",
  "autre",
] as const;

export const ORGANIZATION_RELATION_LABELS: Record<(typeof ORGANIZATION_PROJECT_RELATIONS)[number], string> = {
  partenaire: "Partenaire",
  fournisseur: "Fournisseur",
  sponsor: "Sponsor",
  "organisme-subsidiant": "Organisme subsidiant",
  financeur: "Financeur",
  donateur: "Donateur",
  client: "Client",
  prospect: "Prospect",
  prestataire: "Prestataire",
  membre: "Membre",
  administrateur: "Administrateur",
  employeur: "Employeur",
  candidature: "Candidature en cours",
  autre: "Autre",
};

// ── Annuaire (C3) ──

export const DIRECTORY_SORTS = ["name", "first_name", "last_exchange", "last_met", "recent", "birthday"] as const;
export type DirectorySort = (typeof DIRECTORY_SORTS)[number];
export const SORT_LABELS: Record<DirectorySort, string> = {
  name: "Nom",
  first_name: "Prénom",
  last_exchange: "Dernier échange",
  last_met: "Dernière rencontre confirmée",
  recent: "Ajout récent",
  birthday: "Anniversaire à venir",
};

export const LIST_COLUMNS = ["organization", "project", "relation", "city", "last_exchange", "next_meeting"] as const;
export type ListColumn = (typeof LIST_COLUMNS)[number];
export const COLUMN_LABELS: Record<ListColumn, string> = {
  organization: "Organisation",
  project: "Projet",
  relation: "Relation",
  city: "Ville",
  last_exchange: "Dernier échange",
  next_meeting: "Prochain rendez-vous",
};

/** Champs qu'une carte peut montrer, dans l'ordre choisi (nom, fonction et organisation sont toujours là). */
export const CARD_FIELDS = ["tags", "contact", "last_exchange", "city", "project", "birthday"] as const;
export type CardField = (typeof CARD_FIELDS)[number];
export const CARD_FIELD_LABELS: Record<CardField, string> = {
  tags: "Étiquettes",
  contact: "Coordonnée principale",
  last_exchange: "Dernier échange",
  city: "Ville",
  project: "Projet",
  birthday: "Anniversaire",
};

export const MISSING_FIELDS = ["email", "phone", "organization", "birthday", "project"] as const;
export type MissingField = (typeof MISSING_FIELDS)[number];
export const MISSING_LABELS: Record<MissingField, string> = {
  email: "Sans adresse mail",
  phone: "Sans téléphone",
  organization: "Sans organisation",
  birthday: "Sans anniversaire",
  project: "Sans projet",
};

/** Canaux filtrables : coordonnées de la fiche et identités vérifiées sur les plateformes (étape 02). */
export const CHANNELS = ["mail", "phone", ...PLATFORMS] as const;
export type Channel = (typeof CHANNELS)[number];

export type DirectorySettings = { layout: "grid" | "list"; sort: DirectorySort; listColumns: ListColumn[]; cardFields: CardField[] };
export const DEFAULT_DIRECTORY_SETTINGS: DirectorySettings = {
  layout: "grid",
  sort: "name",
  listColumns: [...LIST_COLUMNS],
  cardFields: ["tags", "contact", "last_exchange", "city"],
};

/** Le rôle « sans précision » : relier une personne à un projet sans dire ce qu'elle y fait (2 janvier 2027). */
export const GENERIC_ROLE_TYPE = "contact";
/** Liens personnels hors projet qu'un appui suffit à poser ; Famille et Amis restent des cercles (étiquettes). */
export const PERSONAL_TIES = [
  { typeId: "connaissance", label: "Connaissances" },
  { typeId: "collegue", label: "Collègues" },
] as const;
