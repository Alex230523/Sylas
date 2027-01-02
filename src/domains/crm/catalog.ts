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

// ── Profil d'une organisation, par type ──

/**
 * Le type d'une organisation choisit les champs proposés sur sa page. Tous sont facultatifs, et
 * les valeurs restent quand le type change : un club devenu sponsor garde sa salle.
 */
export const ORGANIZATION_KINDS = ["club-adverse", "federation", "sponsor", "subsidiant", "fournisseur", "ecole", "autre"] as const;
export type OrganizationKind = (typeof ORGANIZATION_KINDS)[number];

export const ORGANIZATION_PROFILE_KEYS = [
  "division",
  "venue",
  "colors",
  "nextMatch",
  "lastMatch",
  "bodyRole",
  "keyDates",
  "sponsorAmount",
  "sponsorPeriod",
  "sponsorReturn",
  "grantFile",
  "grantAsked",
  "grantReceived",
  "grantDeadlines",
  "customerNumber",
  "supplies",
  "warranty",
  "faculty",
  "years",
] as const;
export type OrganizationProfileKey = (typeof ORGANIZATION_PROFILE_KEYS)[number];
export type OrganizationProfile = Partial<Record<OrganizationProfileKey, string>>;

export type OrganizationProfileField = { key: OrganizationProfileKey; label: string; group?: string; placeholder?: string };

export const ORGANIZATION_KIND_INFO: Record<
  OrganizationKind,
  { label: string; peopleTitle: string; roles: readonly string[]; fields: readonly OrganizationProfileField[] }
> = {
  "club-adverse": {
    label: "Club adverse",
    peopleTitle: "Les personnes du club",
    roles: ["Coach", "Responsable", "Joueur"],
    fields: [
      { key: "division", label: "Division" },
      { key: "venue", label: "Salle" },
      { key: "colors", label: "Couleurs" },
      { key: "nextMatch", label: "Prochain", group: "Matchs", placeholder: "Samedi 16 janvier, 14 h, à domicile" },
      { key: "lastMatch", label: "Dernier", group: "Matchs", placeholder: "Gagné 3 – 1, le 21 novembre" },
    ],
  },
  federation: {
    label: "Fédération ou ligue",
    peopleTitle: "Les personnes de contact",
    roles: ["Personne de contact", "Président", "Secrétaire"],
    fields: [
      { key: "bodyRole", label: "Rôle" },
      { key: "keyDates", label: "Dates à retenir" },
    ],
  },
  sponsor: {
    label: "Sponsor",
    peopleTitle: "Les personnes de contact",
    roles: ["Personne de contact"],
    fields: [
      { key: "sponsorAmount", label: "Montant" },
      { key: "sponsorPeriod", label: "Période" },
      { key: "sponsorReturn", label: "Promis en échange" },
    ],
  },
  subsidiant: {
    label: "Pouvoir subsidiant",
    peopleTitle: "Les personnes de contact",
    roles: ["Gestionnaire du dossier", "Personne de contact"],
    fields: [
      { key: "grantFile", label: "Dossier" },
      { key: "grantAsked", label: "Montant demandé" },
      { key: "grantReceived", label: "Montant reçu" },
      { key: "grantDeadlines", label: "Échéances" },
    ],
  },
  fournisseur: {
    label: "Fournisseur",
    peopleTitle: "Les personnes de contact",
    roles: ["Personne de contact", "Commercial"],
    fields: [
      { key: "customerNumber", label: "Numéro de client" },
      { key: "supplies", label: "Ce qu'il fournit" },
      { key: "warranty", label: "Garantie" },
    ],
  },
  ecole: {
    label: "École ou unif",
    peopleTitle: "Les personnes de contact",
    roles: ["Personne de contact", "Professeur"],
    fields: [
      { key: "faculty", label: "Faculté" },
      { key: "years", label: "Années" },
    ],
  },
  autre: { label: "Autre", peopleTitle: "Les personnes de contact", roles: ["Personne de contact"], fields: [] },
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
