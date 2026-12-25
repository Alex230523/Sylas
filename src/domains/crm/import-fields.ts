/** Les champs qu'une colonne de fichier peut remplir. À part : l'écran d'import les lit aussi, sans le reste du cœur. */
export const IMPORT_FIELDS = {
  fullName: "Nom complet",
  givenName: "Prénom",
  familyName: "Nom",
  organization: "Organisation",
  jobTitle: "Fonction",
  email: "Adresse mail",
  phone: "Téléphone",
  birthday: "Anniversaire",
  street: "Rue et numéro",
  postalCode: "Code postal",
  city: "Ville",
  country: "Pays",
  linkedin: "Profil LinkedIn",
  tags: "Étiquettes",
  notes: "Notes",
} as const;
export type ImportField = keyof typeof IMPORT_FIELDS;
export const IMPORT_FIELD_IDS = Object.keys(IMPORT_FIELDS) as [ImportField, ...ImportField[]];
/** Un champ par colonne ; null : la colonne n'est pas lue. */
export type Mapping = (ImportField | null)[];
