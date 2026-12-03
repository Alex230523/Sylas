import { decryptField, encryptField, type Keyring } from "../../lib/crypto/field-encryption";

/**
 * Chiffrement des champs de santé (ADR 0007, ADR 0024). Chaque champ a son
 * contexte, lié à sa ligne et à sa colonne : un chiffré recopié ailleurs ne
 * se déchiffre pas (on ne peut pas faire passer le nom d'un médicament pour
 * le motif d'un rendez-vous).
 */
export const HEALTH_CONTEXT = {
  treatmentName: (id: string) => `health:treatment:${id}:name`,
  treatmentDetails: (id: string) => `health:treatment:${id}:details`,
  conditionTitle: (id: string) => `health:condition:${id}:title`,
  conditionNotes: (id: string) => `health:condition:${id}:notes`,
  vaccineName: (id: string) => `health:vaccine:${id}:name`,
  vaccineNotes: (id: string) => `health:vaccine:${id}:notes`,
  appointmentReason: (id: string) => `health:appointment:${id}:reason`,
  appointmentNotes: (id: string) => `health:appointment:${id}:notes`,
  practitionerSpecialty: (personId: string) => `health:practitioner:${personId}:specialty`,
  // Lot 5 : une mesure d'Apple Santé (valeur JSON d'un jour).
  metricValue: (id: string) => `health:metric:${id}:value`,
} as const;

export function seal(keyring: Keyring, value: string | null | undefined, context: string): string | null {
  return value ? encryptField(keyring, value, context) : null;
}

export function open(keyring: Keyring, value: string | null, context: string): string | null {
  return value ? decryptField(keyring, value, context) : null;
}
