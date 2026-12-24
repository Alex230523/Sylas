/**
 * Appareils de santé (lot B) : sortes d'appareils et chemins d'arrivée des
 * mesures. Fonctions et constantes pures, sans dépendance à Node : les
 * formulaires du navigateur les importent.
 */
export const DEVICE_CATEGORIES = {
  scale: "Balance",
  watch: "Montre ou bracelet",
  chest_strap: "Ceinture cardiaque",
  blood_pressure: "Tensiomètre",
  oximeter: "Oxymètre",
  thermometer: "Thermomètre",
  sleep_sensor: "Capteur de sommeil",
  other: "Autre",
} as const;
export type DeviceCategory = keyof typeof DEVICE_CATEGORIES;

/** Par où les mesures entrent dans SYLAS. « unverified » : Alex ne sait pas encore, rien n'est promis. */
export const DEVICE_PATHS = {
  apple_health: "Apple Santé (Health Auto Export)",
  garmin: "Garmin (API personnelle)",
  file: "Fichier exporté",
  manual: "Saisie à la main",
  unverified: "À vérifier",
} as const;
export type DevicePath = keyof typeof DEVICE_PATHS;
