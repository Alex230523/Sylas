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
  // Socle des mesures (ADR 0058) : une observation horodatée (valeur, unité, nature, provenance), en un JSON.
  observation: (id: string) => `health:observation:${id}:data`,
  // Lot B : une fiche d'appareil de santé (marque, modèle, chemin, notes), en un JSON.
  device: (id: string) => `health:device:${id}:data`,
  // Ce qu'un envoi d'Apple Santé n'a pas gardé (noms de mesures et raisons, sans valeur).
  receiptIgnored: (id: string) => `health:receipt:${id}:ignored`,
  // Fiche, prises de sang et génome (décembre 2026).
  profile: "health:profile:data",
  labReportLab: (id: string) => `health:lab:${id}:lab`,
  labReportNotes: (id: string) => `health:lab:${id}:notes`,
  labResult: (id: string) => `health:lab-result:${id}:data`,
  genomeProvider: "health:genome:provider",
  genomeData: "health:genome:genotypes",
  markerRsid: (id: string) => `health:marker:${id}:rsid`,
  markerLabel: (id: string) => `health:marker:${id}:label`,
  markerNote: (id: string) => `health:marker:${id}:note`,
  markerGenotype: (id: string) => `health:marker:${id}:genotype`,
  // Plan unique 36 : un contact d'urgence (fiche du CRM, nom et numéro notés, lien), en un JSON.
  emergencyContact: (id: string) => `health:emergency:${id}:data`,
} as const;

export function seal(keyring: Keyring, value: string | null | undefined, context: string): string | null {
  return value ? encryptField(keyring, value, context) : null;
}

export function open(keyring: Keyring, value: string | null, context: string): string | null {
  return value ? decryptField(keyring, value, context) : null;
}
