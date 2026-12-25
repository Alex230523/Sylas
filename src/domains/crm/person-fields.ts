/**
 * Les champs complémentaires d'une fiche (Communication V7, C4, étape 14A), sans base : importables par l'interface.
 * Ceux qui existaient déjà (anniversaire, idées et historique des cadeaux, compétences, parcours) restent où ils sont.
 */
type Field = {
  label: string;
  group: FieldGroup;
  /** Plusieurs valeurs possibles, dont une principale. */
  many: boolean;
  /** Intitulé de la précision facultative ; absent : pas de précision. */
  detail?: string;
  placeholder?: string;
  input?: "date" | "timezone";
  /** Le champ désigne quelqu'un : il peut mener à sa fiche. `typeId` : ce que cette personne est pour elle. */
  person?: { typeId?: string };
};
export const FIELD_GROUPS = {
  identite: "Identité",
  entourage: "Entourage",
  communication: "Communication",
  quotidien: "Vie quotidienne",
  parcours: "Parcours",
  rencontre: "Première rencontre",
} as const;
export type FieldGroup = keyof typeof FIELD_GROUPS;

export const PERSON_FIELDS = {
  middle_name: { label: "Deuxième prénom", group: "identite", many: true },
  nickname: { label: "Surnom", group: "identite", many: true },
  nationality: { label: "Nationalité", group: "identite", many: true },
  birth_place: { label: "Lieu de naissance", group: "identite", many: false },
  family_status: { label: "Situation familiale", group: "entourage", many: false, placeholder: "En couple" },
  partner: { label: "Conjoint ou partenaire", group: "entourage", many: false, person: { typeId: "partenaire-vie" } },
  child: { label: "Enfant", group: "entourage", many: true, detail: "Âge ou année de naissance", person: { typeId: "enfant" } },
  pet: { label: "Animal de compagnie", group: "entourage", many: true, detail: "Espèce" },
  preferred_language: { label: "Langue préférée", group: "communication", many: false },
  language_with_me: { label: "Langue utilisée avec toi", group: "communication", many: false },
  language_level: { label: "Niveau dans une langue", group: "communication", many: true, detail: "Niveau", placeholder: "Néerlandais" },
  timezone: { label: "Fuseau horaire", group: "communication", many: false, input: "timezone", placeholder: "Europe/Brussels" },
  hobby: { label: "Loisir", group: "quotidien", many: true },
  interest: { label: "Centre d'intérêt", group: "quotidien", many: true },
  sport: { label: "Sport pratiqué", group: "quotidien", many: true, detail: "Club ou niveau" },
  food: { label: "Préférence alimentaire", group: "quotidien", many: true },
  clothing_size: { label: "Taille de vêtements", group: "quotidien", many: true, detail: "Pour quoi" },
  vehicle: { label: "Véhicule", group: "quotidien", many: true, detail: "Couleur ou plaque" },
  expertise: { label: "Domaine d'expertise", group: "parcours", many: true },
  diploma: { label: "Diplôme ou formation", group: "parcours", many: true, detail: "École et période" },
  met_on: { label: "Date de la première rencontre", group: "rencontre", many: false, input: "date" },
  met_how: { label: "Circonstances", group: "rencontre", many: false },
  met_through: { label: "Qui vous a présentés", group: "rencontre", many: false, person: {} },
} as const satisfies Record<string, Field>;
export type PersonField = keyof typeof PERSON_FIELDS;
export const PERSON_FIELD_IDS = Object.keys(PERSON_FIELDS) as [PersonField, ...PersonField[]];
/** Champs à une seule valeur. */
export const SINGLE_FIELDS = PERSON_FIELD_IDS.filter((f) => !PERSON_FIELDS[f].many);
export const fieldInfo = (field: PersonField): Field => PERSON_FIELDS[field];

/** L'heure qu'il est là-bas, ou null si le fuseau n'existe pas. */
export function timeIn(timezone: string, now = new Date()): string | null {
  try {
    return new Intl.DateTimeFormat("fr-BE", { timeZone: timezone, hour: "2-digit", minute: "2-digit" }).format(now);
  } catch {
    return null;
  }
}

export type PersonFact = {
  id: string;
  field: PersonField;
  value: string;
  detail: string | null;
  isPrimary: boolean;
  /** Date de la dernière correction. */
  updatedAt: Date;
  /** La fiche de la personne nommée, si Alex l'a reliée. */
  linked: { id: string; name: string } | null;
};
