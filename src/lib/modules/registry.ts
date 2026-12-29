/**
 * Catalogue des modules de SYLAS, repris du plan directeur (20 modules, lots 0 à 9), plus Messages
 * (intégration du 19/12/2026), séparé des Mails.
 *
 * C'est la source de vérité des métadonnées (nom, lot, difficulté, urgence) ;
 * la base ne garde que l'interrupteur choisi (table module_settings). Quand un
 * module passe sa recette, on change son `status` ici dans la même pull
 * request que son code. Le détail de chaque module est dans
 * docs/cahier-des-charges/<id>.md.
 */
export type ModuleStatus = "livré" | "en recette" | "à venir";

export type ModuleDefinition = {
  id: string;
  label: string;
  lot: number;
  /** 1 = un week-end, 5 = plusieurs semaines avec une partie risquée. */
  difficulty: 1 | 2 | 3 | 4 | 5;
  /** 5 = utilisé chaque jour, à faire en premier. */
  urgency: 1 | 2 | 3 | 4 | 5;
  summary: string;
  status: ModuleStatus;
  /** Peut être coupé par l'interrupteur (le socle, jamais). */
  toggleable: boolean;
};

export const MODULES: readonly ModuleDefinition[] = [
  {
    id: "socle",
    label: "Socle et sécurité",
    lot: 0,
    difficulty: 4,
    urgency: 5,
    status: "en recette",
    toggleable: false,
    summary:
      "Passkey + TOTP, contextes, liens universels, journal d'événements, recherche ⌘K, notifications, centre des connecteurs, sauvegardes.",
  },
  {
    id: "cockpit",
    label: "Cockpit",
    lot: 1,
    difficulty: 2,
    urgency: 5,
    status: "en recette",
    toggleable: false,
    summary: "Agenda du jour, 3 priorités, mails à traiter, prises du jour, séance prévue, météo, objectifs ; Hall of Fame en bas.",
  },
  {
    id: "agenda",
    label: "Agenda",
    lot: 1,
    difficulty: 3,
    urgency: 5,
    status: "en recette",
    toggleable: true,
    summary: "Extension d'Apple Calendar dans les deux sens, couleurs par contexte, tâches liées aux événements.",
  },
  {
    id: "taches",
    label: "Tâches",
    lot: 1,
    difficulty: 3,
    urgency: 5,
    status: "en recette",
    toggleable: true,
    summary: "Urgence calculée, vues Aujourd'hui / Par contexte / En attente, récurrences, capture rapide.",
  },
  {
    id: "mails",
    label: "Mails + tri IA",
    lot: 2,
    difficulty: 4,
    urgency: 5,
    status: "en recette",
    toggleable: true,
    summary: "Boîte unifiée Outlook + Gmail, classement par contexte et type, résumé, échéance extraite, brouillon.",
  },
  {
    id: "messages",
    label: "Messages",
    lot: 2,
    difficulty: 3,
    urgency: 4,
    status: "en recette",
    toggleable: true,
    summary:
      "Slack, et par le Mac (Beeper) WhatsApp, Messenger, Instagram et LinkedIn : ce qui attend une réponse, relié aux contacts, casquettes et tâches. Lecture seule, rien n'est envoyé.",
  },
  {
    id: "assistant",
    label: "Assistant SYLAS",
    lot: 2,
    difficulty: 4,
    urgency: 4,
    status: "en recette",
    toggleable: true,
    summary: "Orbe et voix, chat, briefing du matin, revue du dimanche, actions en langage naturel validées.",
  },
  {
    id: "automatisations",
    label: "Centre d'automatisations",
    lot: 2,
    difficulty: 3,
    urgency: 4,
    status: "en recette",
    toggleable: true,
    summary: "Règles « quand… alors… » avec interrupteur, journal d'exécution et bouton tester.",
  },
  {
    id: "mega-hub",
    label: "Projets (applications)",
    lot: 2,
    difficulty: 3,
    urgency: 4,
    status: "en recette",
    toggleable: true,
    summary: "Tâches et demandes de Parasport Manager, Prêt, Volte et futures apps via le contrat SYLAS.",
  },
  {
    id: "crm",
    label: "CRM perso/pro",
    lot: 3,
    difficulty: 3,
    urgency: 4,
    status: "en recette",
    toggleable: true,
    summary: "Personnes et organisations, historique automatique, rappels, filtres.",
  },
  {
    id: "sante",
    label: "Santé",
    lot: 3,
    difficulty: 2,
    urgency: 3,
    status: "en recette",
    toggleable: true,
    summary: "Compléments et médicaments, rappels de prise, stock, rendez-vous, vaccins.",
  },
  {
    id: "documents",
    label: "Documents et admin",
    lot: 3,
    difficulty: 2,
    urgency: 3,
    status: "en recette",
    toggleable: true,
    summary: "Factures, contrats, garanties via Paperless-ngx : OCR, classement, dates d'expiration.",
  },
  {
    id: "finances",
    label: "Finances",
    lot: 4,
    difficulty: 4,
    urgency: 3,
    status: "en recette",
    toggleable: true,
    summary: "Actual Budget (un budget par entité), Enable Banking, catégories proposées par Claude, revue du mois, patrimoine.",
  },
  {
    id: "sport",
    label: "Sport",
    lot: 5,
    difficulty: 3,
    urgency: 3,
    status: "en recette",
    toggleable: true,
    summary: "Séances d'Apple Santé et arrivées à la salle, rotation, forme du jour, objectifs, records, matériel ; Strava affiché.",
  },
  {
    id: "journal",
    label: "Journal et habitudes",
    lot: 5,
    difficulty: 2,
    urgency: 2,
    status: "en recette",
    toggleable: true,
    summary: "Habitudes du jour, journal pré-rempli avec la journée, humeur.",
  },
  {
    id: "hall-of-fame",
    label: "Objectifs et Hall of Fame",
    lot: 6,
    difficulty: 3,
    urgency: 2,
    status: "en recette",
    toggleable: true,
    summary: "Tous les objectifs réunis (perso, sport), trophées automatiques, billets, frise de vie, récap annuel.",
  },
  {
    id: "voyages",
    label: "Voyages et souvenirs",
    lot: 6,
    difficulty: 4,
    urgency: 2,
    status: "en recette",
    toggleable: true,
    summary: "Planificateur, carte des lieux visités, billets et photos Immich rattachés, carnet de voyage.",
  },
  {
    id: "notes",
    label: "Notes",
    lot: 7,
    difficulty: 4,
    urgency: 3,
    status: "en recette",
    toggleable: true,
    summary: "Éditeur à blocs, [[liens]] vers tout élément, rétroliens, mémo vocal, recherche par le sens.",
  },
  {
    id: "homestead",
    label: "Homestead",
    lot: 7,
    difficulty: 3,
    urgency: 2,
    status: "en recette",
    toggleable: true,
    summary: "Lieux × systèmes d'autonomie × phases × budget, recherche de terrain, calendrier potager.",
  },
  {
    id: "inventaire",
    label: "Inventaire digital",
    lot: 8,
    difficulty: 2,
    urgency: 2,
    status: "en recette",
    toggleable: true,
    summary: "Bibliothèque, objets et garanties, collections, wishlist, prêts, papiers d'identité.",
  },
  {
    id: "maison-streameo",
    label: "Maison connectée et Streameo",
    lot: 9,
    difficulty: 3,
    urgency: 1,
    status: "en recette",
    toggleable: true,
    summary:
      "Home Assistant (appareils par pièce, scènes, soirée film, mode absence) et Streameo (profils, reprise de lecture, historique).",
  },
];

export function findModule(id: string): ModuleDefinition | undefined {
  return MODULES.find((m) => m.id === id);
}

/** Un module livré (ou en recette) peut fonctionner ; un module à venir n'existe pas encore. */
export function isAvailable(module: ModuleDefinition): boolean {
  return module.status !== "à venir";
}
