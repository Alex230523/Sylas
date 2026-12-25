import type { ObservationKind } from "./catalog";
import type { DeviceCategory } from "./device-format";

/**
 * Fiches de compatibilité (lot B) : ce que les marques et leurs fiches
 * d'application DISENT écrire dans Apple Santé, relevé à la date indiquée.
 * Fonctions et données pures.
 *
 * Ce ne sont pas des essais : aucun de ces appareils n'a été branché à SYLAS.
 * Chaque affirmation porte sa source et son niveau de preuve ; ce qui n'a pas
 * pu être vérifié est dit « non vérifié ». Seule la mention « Des mesures
 * reçues » sur une fiche d'appareil prouve qu'un appareil arrive.
 */
export type EvidenceLevel = "vendor" | "community" | "unverified";
export const EVIDENCE_LABELS: Record<EvidenceLevel, string> = {
  vendor: "dit par la marque",
  community: "rapporté par des utilisateurs ou la presse",
  unverified: "non vérifié",
};

export type CompatEntry = {
  id: string;
  brand: string;
  model: string;
  category: DeviceCategory;
  /** Jour où les sources ont été relues. */
  checkedOn: string;
  /** Mesures que SYLAS sait lire et que l'application de la marque dit écrire dans Apple Santé. */
  viaAppleHealth: { kinds: ObservationKind[]; evidence: EvidenceLevel };
  /** Ce qui reste dans l'application de la marque, d'après ce qui a été lu. */
  staysInApp: string;
  /** Coût récurrent pour que les mesures arrivent, s'il y en a un. */
  recurringCost: string;
  notes: string[];
  sources: { label: string; url: string }[];
};

export const COMPAT_CHECKED_ON = "2026-12-24";

export const DEVICE_COMPAT: readonly CompatEntry[] = [
  {
    id: "renpho-scales",
    brand: "Renpho",
    model: "Balances (application Renpho Health)",
    category: "scale",
    checkedOn: COMPAT_CHECKED_ON,
    viaAppleHealth: { kinds: ["weight", "body_fat_pct", "bmi", "lean_mass"], evidence: "vendor" },
    staysInApp:
      "Masse musculaire, eau corporelle, masse osseuse, métabolisme de base, âge corporel et mesures par membre : la fiche de l'application ne dit pas qu'ils vont dans Apple Santé.",
    recurringCost: "Aucun abonnement n'est mentionné pour la synchronisation avec Apple Santé.",
    notes: [
      "La fiche App Store de Renpho Health cite le pourcentage de graisse, l'IMC et la masse maigre comme synchronisés vers Apple Santé après autorisation ; une autre version de la fiche cite aussi le poids et la taille.",
      "L'export de fichier depuis l'application et son format n'ont pas pu être vérifiés : à constater sur un vrai export avant de compter dessus pour les autres mesures.",
      "Des avis d'utilisateurs signalent des pannes ponctuelles de synchronisation après une mise à jour de l'application.",
    ],
    sources: [{ label: "Renpho Health sur l'App Store", url: "https://apps.apple.com/us/app/renpho-health/id1543340610" }],
  },
  {
    id: "withings-scales",
    brand: "Withings",
    model: "Balances et tensiomètres (application Withings)",
    category: "scale",
    checkedOn: COMPAT_CHECKED_ON,
    viaAppleHealth: { kinds: [], evidence: "unverified" },
    staysInApp: "La liste exacte des mesures écrites dans Apple Santé n'a pas pu être relue sur la page de Withings.",
    recurringCost:
      "Compte créé à partir du 13 octobre 2026 : l'abonnement Withings+ est demandé pour la synchronisation automatique vers Apple Santé et les applications tierces (99,50 $ par an ou 9,95 $ par mois aux États-Unis d'après la presse ; prix en euros non vérifié). Compte créé jusqu'au 12 octobre 2026 : synchronisation gratuite, d'après Withings.",
    notes: [
      "La règle suit la date de création du compte, pas l'appareil : un ancien compte garde la synchronisation gratuite avec un nouvel appareil.",
      "L'export manuel de l'historique (CSV ou PDF) reste possible sans abonnement d'après la presse : il passerait par « Importer un fichier ».",
      "Pour un nouveau compte, l'abonnement dépasse à lui seul le budget mensuel de SYLAS.",
    ],
    sources: [
      {
        label: "Withings : Apps partenaires, Apple Health",
        url: "https://support.withings.com/hc/en-us/articles/203934573-Partner-Apps-What-is-Apple-Health",
      },
      { label: "MacRumors, 15 octobre 2026", url: "https://www.macrumors.com/2026/10/15/withings-plus-apple-health-syncing/" },
      {
        label: "Android Authority, 16 octobre 2026",
        url: "https://www.androidauthority.com/withings-apple-health-google-health-connect-sync-paywall-3724240/",
      },
    ],
  },
  {
    id: "hume-body-pod",
    brand: "Hume",
    model: "Body Pod (application Hume Health)",
    category: "scale",
    checkedOn: COMPAT_CHECKED_ON,
    viaAppleHealth: { kinds: [], evidence: "unverified" },
    staysInApp:
      "L'application se connecte à Apple Santé d'après un test de presse, mais quelles mesures de la balance elle y écrit n'a pas pu être vérifié. Les mesures par membre et le score de santé sont montrés dans l'application.",
    recurringCost: "Abonnement Hume Plus facultatif (9,99 $ par mois d'après la presse) pour les fonctions avancées de l'application.",
    notes: [
      "Aucune API publique ni export complet n'a été trouvé.",
      "À vérifier dans l'app Santé de l'iPhone avant d'acheter pour SYLAS : sans écriture dans Apple Santé ni export, rien n'arriverait ici.",
    ],
    sources: [
      { label: "Wareable : essai du Body Pod", url: "https://www.wareable.com/health-tech/hume-health-body-pod-review" },
      { label: "Hume : questions fréquentes", url: "https://www.myhumehealth.com/pages/faq" },
    ],
  },
  {
    id: "garmin-index-s2",
    brand: "Garmin",
    model: "Index S2 (Garmin Connect)",
    category: "scale",
    checkedOn: COMPAT_CHECKED_ON,
    viaAppleHealth: { kinds: ["weight", "body_fat_pct"], evidence: "community" },
    staysInApp: "Masse musculaire, masse osseuse et eau corporelle : rien ne dit qu'elles vont dans Apple Santé.",
    recurringCost: "Aucun abonnement n'est mentionné.",
    notes: [
      "D'après le forum de Garmin, Garmin Connect écrit le poids et le pourcentage de graisse dans Apple Santé (réglage « Body Fat Percentage » dans les accès de Santé).",
      "Une panne de plusieurs semaines de cette synchronisation a été signalée fin 2022, puis corrigée par une mise à jour de Garmin Connect.",
      "La page d'aide officielle de Garmin sur le partage avec Apple Santé n'a pas pu être lue : la liste complète reste à vérifier.",
    ],
    sources: [
      {
        label: "Forum Garmin : graisse corporelle et Apple Santé",
        url: "https://forums.garmin.com/apps-software/mobile-apps-web/f/garmin-connect-mobile-ios/449002/recently-body-fat-percentage-is-only-intermittently-synching-to-apple-health",
      },
      { label: "Garmin : partager Garmin Connect avec Apple Santé", url: "https://support.garmin.com/en-US/?faq=lK5FPB9iPF5PXFkIpFlFPA" },
    ],
  },
];
