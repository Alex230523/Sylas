import { actualBudget } from "./actual-budget";
import { github } from "./github";
import { homeAssistant } from "./home-assistant";
import { garmin } from "./garmin";
import { gmail } from "./gmail";
import { googleCalDav } from "./google-caldav";
import { icloudCalDav } from "./icloud-caldav";
import { icloudCardDav } from "./icloud-carddav";
import { immich } from "./immich";
import { outlook } from "./outlook";
import { paperless } from "./paperless";
import { pcmCalendar } from "./pcm-calendar";
import { slack } from "./slack";
import { strava } from "./strava";
import { sylasContract } from "./sylas-contract";
import type { ConnectorDefinition } from "./types";

/**
 * Registre des connecteurs.
 *
 * `CONNECTOR_DEFINITIONS` contient les connecteurs CODÉS : au lot 1, Apple
 * Calendar (iCloud CalDAV, deux sens) et le flux Parasport Manager (lecture) ;
 * au lot 2, Gmail / Google Workspace et Outlook.com (mails, ADR 0018), les
 * applications du méga hub (contrat SYLAS, ADR 0021) et GitHub (lecture) ;
 * au lot 3, les contacts iCloud (CardDAV, deux sens, ADR 0023) et Paperless-ngx ;
 * au lot 4, Actual Budget (un connecteur par budget, ADR 0026) ; au lot 5,
 * Strava (affichage seul, cache de 7 jours, ADR 0028) ; au lot 6, Immich
 * (photos des voyages, métadonnées seulement, ADR 0030) ; au lot 9, Home
 * Assistant (maison connectée, ADR 0035) ; au lot 20, Google Agenda (CalDAV
 * avec jeton OAuth, même application que Gmail). Apple Santé n'est pas
 * un connecteur : Health Auto Export ENVOIE ses données avec un jeton de
 * capture (portée « sante »), comme les Raccourcis iOS (ADR 0015) ; Streameo
 * non plus (portée « streameo », lot 9).
 *
 * `CONNECTOR_CATALOG` liste tous les connecteurs prévus par le plan directeur,
 * pour que le centre des connecteurs montre honnêtement ce qui arrive et quand.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- chaque connecteur a ses propres types de réglages
export const CONNECTOR_DEFINITIONS: readonly ConnectorDefinition<any, any>[] = [
  icloudCalDav,
  pcmCalendar,
  gmail,
  outlook,
  sylasContract,
  github,
  icloudCardDav,
  paperless,
  actualBudget,
  strava,
  immich,
  homeAssistant,
  googleCalDav,
  slack,
  garmin,
];

export type PlannedConnector = {
  kind: string;
  label: string;
  lot: number;
  /** Ce que la source apporte à SYLAS. */
  purpose: string;
  /** Point d'attention connu (plan directeur, « Limites connues des connecteurs »). */
  caveat?: string;
  /** Source qui ENVOIE à SYLAS avec un jeton de capture de cette portée (pas un connecteur qu'on synchronise). */
  inboundScope?: string;
};

export const CONNECTOR_CATALOG: readonly PlannedConnector[] = [
  {
    kind: "icloud-caldav",
    label: "Apple Calendar (iCloud CalDAV)",
    lot: 1,
    purpose: "Agenda dans les deux sens",
    caveat: "Mot de passe d'application Apple, double authentification requise.",
  },
  { kind: "pcm-calendar", label: "Calendrier Parasport Manager", lot: 1, purpose: "Matchs et entraînements Tigerstorm" },
  {
    kind: "outlook-graph",
    label: "Outlook.com (Microsoft Graph)",
    lot: 2,
    purpose: "Mails personnels",
    caveat: "Le secret de l'application Azure expire (24 mois au plus) : SYLAS prévient 30 jours avant.",
  },
  {
    kind: "gmail",
    label: "Gmail et Google Workspace",
    lot: 2,
    purpose: "Mails du club (Gmail) et de Prêt (Workspace)",
    caveat: "Application OAuth à publier, sinon les jetons expirent après 7 jours ; Workspace : l'administrateur autorise l'application.",
  },
  { kind: "sylas-contract", label: "Apps du méga hub (contrat SYLAS)", lot: 2, purpose: "Tâches et demandes de PCM, Prêt, Volte" },
  {
    kind: "github",
    label: "GitHub",
    lot: 2,
    purpose: "Activité des dépôts (méga hub)",
    caveat: "Jeton « fine-grained » en lecture seule, à renouveler à son expiration.",
  },
  {
    kind: "icloud-carddav",
    label: "Contacts iCloud (CardDAV)",
    lot: 3,
    purpose: "Personnes du CRM, dans les deux sens",
    caveat: "Mot de passe d'application Apple (celui de l'agenda peut servir).",
  },
  {
    kind: "paperless",
    label: "Paperless-ngx",
    lot: 3,
    purpose: "Factures, contrats, garanties : OCR et classement (sur le NAS)",
    caveat: "Jeton d'API créé dans Paperless ; papiers d'identité et documents de santé restent dans le coffre chiffré de SYLAS.",
  },
  {
    kind: "actual-budget",
    label: "Actual Budget",
    lot: 4,
    purpose: "Budgets perso, Tigerstorm et Prêt ; transactions bancaires par Enable Banking, réglé dans Actual",
    caveat: "Consentement bancaire de 90 jours au plus, à renouveler dans Actual : SYLAS prévient 14 jours avant.",
  },
  {
    kind: "strava",
    label: "Strava",
    lot: 5,
    purpose: "Activités des 7 derniers jours et compteurs du matériel, affichés seulement",
    caveat: "Politique de l'API : cache de 7 jours au plus, jamais d'IA ; abonnement Strava exigé des développeurs depuis juin 2026.",
  },
  {
    kind: "health-auto-export",
    label: "Apple Santé (Health Auto Export)",
    lot: 5,
    purpose: "Séances, sommeil, variabilité cardiaque, pouls au repos, poids, pas",
    caveat: "L'app de l'iPhone envoie elle-même (jeton de portée « Apple Santé »), seulement quand l'iPhone est déverrouillé.",
    inboundScope: "sante",
  },
  {
    kind: "immich",
    label: "Immich",
    lot: 6,
    purpose: "Photos des voyages : jours, villes et pins de la carte (les images restent dans Immich)",
    caveat: "Sur le NAS (profil « photos ») ; clé d'API limitée à asset.read et asset.view. Compter 4 Go de RAM de plus pour Immich.",
  },
  {
    kind: "home-assistant",
    label: "Home Assistant",
    lot: 9,
    purpose: "Maison connectée : appareils par pièce, scènes, soirée film et mode absence",
    caveat: "Sur le NAS (profil « maison ») ; jeton longue durée chiffré. Serrures, alarme et portes motorisées : lues, jamais pilotées.",
  },
  {
    kind: "streameo",
    label: "Streameo",
    lot: 9,
    purpose: "Profils, reprise de lecture et historique (contrat Streameo v1)",
    caveat: "Streameo envoie lui-même ses événements de lecture (jeton de portée « Streameo ») ; aucune image ni vidéo n'est gardée.",
    inboundScope: "streameo",
  },
  {
    kind: "google-caldav",
    label: "Google Agenda (CalDAV)",
    lot: 20,
    purpose: "Agenda Google dans les deux sens",
    caveat:
      "Même application OAuth que Gmail ; API CalDAV à activer dans Google Cloud, portée « calendar » à ajouter à l'écran de consentement.",
  },
  {
    kind: "garmin",
    label: "Garmin (Body Battery et VFC)",
    lot: 20,
    purpose: "Body Battery et variabilité cardiaque de la nuit ; le reste passe par Apple Santé",
    caveat: "Clé de l'API personnelle créée dans Garmin Connect (30 jours à un an) ; quelques requêtes par jour seulement.",
  },
  {
    kind: "slack",
    label: "Slack",
    lot: 20,
    purpose: "Messages privés et mentions qui t'attendent, dans « Qui attend quoi » ; une tâche d'un clic",
    caveat: "Application interne à ton espace, jeton utilisateur (xoxp-) en lecture seule ; rien n'est écrit dans Slack.",
  },
];

export function findDefinition(kind: string): ConnectorDefinition<unknown, unknown> | undefined {
  return CONNECTOR_DEFINITIONS.find((d) => d.kind === kind);
}
