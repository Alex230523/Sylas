import { defineConfig, devices } from "@playwright/test";
import {
  E2E_BASE_URL,
  E2E_ENCRYPTION_KEYS,
  E2E_FAKE_AI_URL,
  E2E_FAKE_GARMIN_URL,
  E2E_FAKE_GOOGLE_ROUTES_URL,
  E2E_FAKE_IRAIL_URL,
  E2E_FAKE_OPENLIBRARY_URL,
  E2E_FAKE_SLACK_URL,
  E2E_FAKE_TRANSLATOR_URL,
  E2E_FAKE_WEATHER_URL,
  E2E_PORT,
  E2E_SETUP_TOKEN,
} from "./tests/support/e2e-settings";

/**
 * Tests de bout en bout (Playwright), lancés par `npm run test:e2e`.
 *
 * Ce script (tests/support/e2e-run.ts) crée une base PostgreSQL jetable, la
 * passe dans SYLAS_E2E_DATABASE_URL, puis lance Playwright. Playwright
 * construit SYLAS dans .next-e2e et démarre son serveur autonome (le même que
 * sur le NAS) sur http://localhost:3100 avec des secrets de test (jamais ceux
 * de .env.local).
 *
 * « localhost » et non 127.0.0.1 : les passkeys exigent un nom de domaine, et
 * http://localhost est considéré comme sûr par les navigateurs.
 *
 * Les parcours, dans l'ordre (projets dépendants) : `socle` (lots 0 et 1 :
 * installation, connexion, tâches, agenda), `lot-2` (mails, assistant,
 * automatisations, méga hub), `lot-3` (contacts, santé, documents), `lot-4`
 * (finances), `lot-5` (sport, mesures d'Apple Santé, journal), `lot-6`
 * (voyages, Immich, Hall of Fame) `lot-7` (notes, mémos, Homestead), `lot-8` (inventaire), `lot-9` (maison, Streameo), `lot-10` (plan 3D du Homestead) et `lot-11` (trouvailles du Homestead), qui reprennent la session du propriétaire
 * enregistrée à la fin du premier. Les
 * faux services (Claude, Open-Meteo, application du hub, Actual Budget) sont
 * lancés par tests/support/e2e-run.ts.
 *
 * Chrome : Playwright utilise le Chromium qu'il a installé
 * (`npx playwright install chromium`). Sans téléchargement possible, indiquer
 * un Chrome existant : SYLAS_E2E_CHROME=/usr/bin/google-chrome.
 */
const PORT = E2E_PORT;
const BASE_URL = E2E_BASE_URL;

export default defineConfig({
  testDir: "tests/e2e",
  workers: 1,
  fullyParallel: false,
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  timeout: 60_000,
  // Sur GitHub Actions, les échecs apparaissent aussi en annotations de la pull request.
  reporter: process.env.GITHUB_ACTIONS ? [["github"], ["list"]] : "list",
  use: {
    baseURL: BASE_URL,
    locale: "fr-BE",
    timezoneId: "Europe/Brussels",
    trace: "retain-on-failure",
    launchOptions: {
      ...(process.env.SYLAS_E2E_CHROME ? { executablePath: process.env.SYLAS_E2E_CHROME } : {}),
      // WebGL logiciel (SwiftShader) pour la carte du lot 6 dans un navigateur sans écran.
      args: ["--enable-unsafe-swiftshader"],
    },
  },
  projects: [
    { name: "socle", testMatch: "socle.spec.ts", use: { ...devices["Desktop Chrome"] } },
    // Les parcours suivants reprennent la session enregistrée par « socle » (E2E_OWNER_STATE).
    { name: "lot-2", testMatch: "lot-02.spec.ts", dependencies: ["socle"], use: { ...devices["Desktop Chrome"] } },
    { name: "lot-3", testMatch: "lot-03.spec.ts", dependencies: ["lot-2"], use: { ...devices["Desktop Chrome"] } },
    { name: "lot-4", testMatch: "lot-04.spec.ts", dependencies: ["lot-3"], use: { ...devices["Desktop Chrome"] } },
    { name: "lot-5", testMatch: "lot-05.spec.ts", dependencies: ["lot-4"], use: { ...devices["Desktop Chrome"] } },
    // Archive Strava déposée dans la page (31/12/2026) : le .zip s'ouvre dans le navigateur, import par lots.
    {
      name: "sport-archive-strava",
      testMatch: "sport-archive-strava.spec.ts",
      dependencies: ["socle"],
      use: { ...devices["Desktop Chrome"] },
    },
    // Export complet de l'app Santé d'Apple déposé dans Santé › Importer (01/01/2027).
    {
      name: "sante-export-apple",
      testMatch: "sante-export-apple.spec.ts",
      dependencies: ["socle"],
      use: { ...devices["Desktop Chrome"] },
    },
    { name: "lot-6", testMatch: "lot-06.spec.ts", dependencies: ["lot-5"], use: { ...devices["Desktop Chrome"] } },
    { name: "lot-7", testMatch: "lot-07.spec.ts", dependencies: ["lot-6"], use: { ...devices["Desktop Chrome"] } },
    { name: "lot-8", testMatch: "lot-08.spec.ts", dependencies: ["lot-7"], use: { ...devices["Desktop Chrome"] } },
    { name: "lot-9", testMatch: "lot-09.spec.ts", dependencies: ["lot-8"], use: { ...devices["Desktop Chrome"] } },
    { name: "lot-10", testMatch: "lot-10.spec.ts", dependencies: ["lot-9"], use: { ...devices["Desktop Chrome"] } },
    { name: "lot-11", testMatch: "lot-11.spec.ts", dependencies: ["lot-10"], use: { ...devices["Desktop Chrome"] } },
    { name: "lot-12", testMatch: "lot-12.spec.ts", dependencies: ["lot-11"], use: { ...devices["Desktop Chrome"] } },
    { name: "lot-12b", testMatch: "lot-12b.spec.ts", dependencies: ["lot-12"], use: { ...devices["Desktop Chrome"] } },
    { name: "lot-13", testMatch: "lot-13.spec.ts", dependencies: ["lot-12b"], use: { ...devices["Desktop Chrome"] } },
    { name: "lot-14b", testMatch: "lot-14b.spec.ts", dependencies: ["lot-13"], use: { ...devices["Desktop Chrome"] } },
    { name: "lot-16", testMatch: "lot-16.spec.ts", dependencies: ["lot-14b"], use: { ...devices["Desktop Chrome"] } },
    // Hors ligne (lot 19) : à part de la chaîne, il ne dépend que des tâches et de l'agenda déjà posés.
    { name: "lot-19", testMatch: "lot-19.spec.ts", dependencies: ["lot-17"], use: { ...devices["Desktop Chrome"] } },
    // Tour de toutes les pages et de leurs boutons (noms, commandes sans risque, liens internes).
    { name: "lot-17", testMatch: "lot-17.spec.ts", dependencies: ["lot-16"], use: { ...devices["Desktop Chrome"] } },
    { name: "lot-18", testMatch: "lot-18.spec.ts", dependencies: ["lot-17"], use: { ...devices["Desktop Chrome"] } },
    { name: "boutons", testMatch: "boutons.spec.ts", dependencies: ["lot-18"], use: { ...devices["Desktop Chrome"] } },
    // Page Sport : volume des douze semaines (chiffres dans les barres) et records récents.
    { name: "sport-volume", testMatch: "sport-volume.spec.ts", dependencies: ["socle"], use: { ...devices["Desktop Chrome"] } },
    // Style Givre, lot 4 : Mails, Messages et Contacts en cartes de verre.
    {
      name: "givre-communication",
      testMatch: "givre-communication.spec.ts",
      dependencies: ["socle"],
      use: { ...devices["Desktop Chrome"] },
    },
    // Plan unique 07 : dix cycles de clics et de fenêtres sans recharger, puis veille, OAuth, réseau, session.
    { name: "plan-07", testMatch: "plan-07.spec.ts", dependencies: ["boutons"], use: { ...devices["Desktop Chrome"] } },
    // Captures d'écran sur les données de démonstration : seulement avec SYLAS_E2E_CAPTURES=<dossier>.
    { name: "captures", testMatch: "captures.spec.ts", dependencies: ["boutons"], use: { ...devices["Desktop Chrome"] } },
    // Style Givre, lots 3B et 3C : projet ouvert en cartes, classement des notes à droite.
    {
      name: "givre-projet-notes",
      testMatch: "givre-projet-notes.spec.ts",
      dependencies: ["socle"],
      use: { ...devices["Desktop Chrome"] },
    },
    // Liste de courses : rayons, mode magasin, souvent achetés.
    { name: "courses", testMatch: "courses.spec.ts", dependencies: ["socle"], use: { ...devices["Desktop Chrome"] } },
    // Inventaire : couvertures des livres sur la vue d'ensemble.
    {
      name: "inventaire-couvertures",
      testMatch: "inventaire-couvertures.spec.ts",
      dependencies: ["socle"],
      use: { ...devices["Desktop Chrome"] },
    },
    // Inventaire : la wishlist partagée par un lien, sans compte.
    {
      name: "inventaire-wishlist-lien",
      testMatch: "inventaire-wishlist-lien.spec.ts",
      dependencies: ["socle"],
      use: { ...devices["Desktop Chrome"] },
    },
    // Inventaire : consommables (stock, « -1 », alerte sous le seuil).
    {
      name: "inventaire-consommables",
      testMatch: "inventaire-consommables.spec.ts",
      dependencies: ["socle"],
      use: { ...devices["Desktop Chrome"] },
    },
    // Accueil des Réglages : sept groupes, recherche, états (01/01/2027).
    { name: "reglages-accueil", testMatch: "reglages-accueil.spec.ts", dependencies: ["socle"], use: { ...devices["Desktop Chrome"] } },
    // Style Givre, lot 6 : titre des fiches, trophées du Hall of Fame.
    { name: "givre-fiches", testMatch: "givre-fiches.spec.ts", dependencies: ["socle"], use: { ...devices["Desktop Chrome"] } },
    // Finances › Biens immobiliers (ADR 0068) : fiche, bail, charges, « j'utilise ce logement ».
    { name: "finances-biens", testMatch: "finances-biens.spec.ts", dependencies: ["socle"], use: { ...devices["Desktop Chrome"] } },
    // Objectifs (ADR 0074) : aperçu, perso, sport, et le Hall of Fame en dernier onglet.
    { name: "objectifs", testMatch: "objectifs.spec.ts", dependencies: ["socle"], use: { ...devices["Desktop Chrome"] } },
    // Documents : proposition au dépôt, d'après le nom du fichier.
    {
      name: "documents-proposition",
      testMatch: "documents-proposition.spec.ts",
      dependencies: ["socle"],
      use: { ...devices["Desktop Chrome"] },
    },
    // Messages (19/12, contrat 2 depuis la V7) : ce parcours n'était rattaché à aucun projet, donc jamais lancé.
    { name: "messages", testMatch: "messages.spec.ts", dependencies: ["socle"], use: { ...devices["Desktop Chrome"] } },
    // Style Givre, lot 3A : colonne de droite des Tâches, grille de l'Agenda en carte.
    { name: "givre-pages", testMatch: "givre-pages.spec.ts", dependencies: ["socle"], use: { ...devices["Desktop Chrome"] } },
    // Agenda : vues Jour, 7 jours et Mois, filtre par calendrier.
    { name: "agenda-vues", testMatch: "agenda-vues.spec.ts", dependencies: ["socle"], use: { ...devices["Desktop Chrome"] } },
    // Agenda › Trajets et lieux (01/01/2027) : lieux fréquents, signaux de l'iPhone, durées apprises.
    { name: "agenda-trajets", testMatch: "agenda-trajets.spec.ts", dependencies: ["socle"], use: { ...devices["Desktop Chrome"] } },
    // Agenda : un événement devient une tâche et inversement (30/12/2026).
    { name: "agenda-nature", testMatch: "agenda-nature.spec.ts", dependencies: ["socle"], use: { ...devices["Desktop Chrome"] } },
    // Style Givre, lot 5 : Sport, Santé et Finances.
    {
      name: "givre-sante-finances",
      testMatch: "givre-sante-finances.spec.ts",
      dependencies: ["socle"],
      use: { ...devices["Desktop Chrome"] },
    },
    // Communication V7, étape 03 : thème, fond, verre, rail, poignée ; rend l'apparence d'origine à la fin.
    { name: "v7-apparence", testMatch: "v7-apparence.spec.ts", dependencies: ["socle"], use: { ...devices["Desktop Chrome"] } },
    // Communication V7, étape 04A : annuaire, fiche à trois vues, organisations suivies, exports.
    { name: "v7-annuaire", testMatch: "v7-annuaire.spec.ts", dependencies: ["socle"], use: { ...devices["Desktop Chrome"] } },
    { name: "v7-fiche-flottante", testMatch: "v7-fiche-flottante.spec.ts", dependencies: ["socle"], use: { ...devices["Desktop Chrome"] } },
    { name: "v7-mails", testMatch: "v7-mails.spec.ts", dependencies: ["socle"], use: { ...devices["Desktop Chrome"] } },
    { name: "v7-mails-gestion", testMatch: "v7-mails-gestion.spec.ts", dependencies: ["socle"], use: { ...devices["Desktop Chrome"] } },
    // Communication V7, étape 06 : participants d'une occurrence (C8).
    {
      name: "v7-agenda-participants",
      testMatch: "v7-agenda-participants.spec.ts",
      dependencies: ["socle"],
      use: { ...devices["Desktop Chrome"] },
    },
    // Communication V7, étape 06B : activité de la fiche contact et « Je l'ai croisé » (C6).
    {
      name: "v7-contacts-activite",
      testMatch: "v7-contacts-activite.spec.ts",
      dependencies: ["socle"],
      use: { ...devices["Desktop Chrome"] },
    },
    { name: "v7-messages", testMatch: "v7-messages.spec.ts", dependencies: ["socle"], use: { ...devices["Desktop Chrome"] } },
    { name: "v7-messages-resume", testMatch: "v7-messages-resume.spec.ts", dependencies: ["socle"], use: { ...devices["Desktop Chrome"] } },
    // Communication V7, étape 17A : rattraper une conversation (MSG6).
    {
      name: "v7-messages-rattraper",
      testMatch: "v7-messages-rattraper.spec.ts",
      dependencies: ["socle"],
      use: { ...devices["Desktop Chrome"] },
    },
    // Communication V7, étape 07A : fenêtre de rédaction et bouton cliquable (M11).
    { name: "v7-mails-redaction", testMatch: "v7-mails-redaction.spec.ts", dependencies: ["socle"], use: { ...devices["Desktop Chrome"] } },
    { name: "v7-mails-enrichi", testMatch: "v7-mails-enrichi.spec.ts", dependencies: ["socle"], use: { ...devices["Desktop Chrome"] } },
    { name: "v7-mails-reponses", testMatch: "v7-mails-reponses.spec.ts", dependencies: ["socle"], use: { ...devices["Desktop Chrome"] } },
    // Relève du Mac 2.1 : le vrai programme Python, un faux Beeper sur le port 23373.
    { name: "v7-releve", testMatch: "v7-releve.spec.ts", dependencies: ["socle"], use: { ...devices["Desktop Chrome"] } },
    {
      name: "v7-messages-reponse",
      testMatch: "v7-messages-reponse.spec.ts",
      dependencies: ["socle"],
      use: { ...devices["Desktop Chrome"] },
    },
    {
      name: "v7-redaction-assistant",
      testMatch: "v7-redaction-assistant.spec.ts",
      dependencies: ["socle"],
      use: { ...devices["Desktop Chrome"] },
    },
    { name: "v7-recherche", testMatch: "v7-recherche.spec.ts", dependencies: ["socle"], use: { ...devices["Desktop Chrome"] } },
    { name: "v7-a-completer", testMatch: "v7-a-completer.spec.ts", dependencies: ["socle"], use: { ...devices["Desktop Chrome"] } },
    { name: "v7-carte", testMatch: "v7-carte.spec.ts", dependencies: ["socle"], use: { ...devices["Desktop Chrome"] } },
    // Atlas (24/12/2026) : import Pin Traveler, de l'aperçu à la carte, réimport et annulation.
    { name: "atlas-import", testMatch: "atlas-import.spec.ts", dependencies: ["socle"], use: { ...devices["Desktop Chrome"] } },
    // Carte à grande échelle : seulement avec un fond posé (SYLAS_E2E_MAP_DIR), sinon le fichier se saute lui-même.
    { name: "atlas-carte", testMatch: "atlas-carte.spec.ts", dependencies: ["atlas-import"], use: { ...devices["Desktop Chrome"] } },
    { name: "v7-reseau", testMatch: "v7-reseau.spec.ts", dependencies: ["socle"], use: { ...devices["Desktop Chrome"] } },
    { name: "v7-chemins", testMatch: "v7-chemins.spec.ts", dependencies: ["socle"], use: { ...devices["Desktop Chrome"] } },
    { name: "v7-evolution", testMatch: "v7-evolution.spec.ts", dependencies: ["socle"], use: { ...devices["Desktop Chrome"] } },
    {
      name: "v7-messages-alertes",
      testMatch: "v7-messages-alertes.spec.ts",
      dependencies: ["socle"],
      use: { ...devices["Desktop Chrome"] },
    },
    { name: "v7-transformer", testMatch: "v7-transformer.spec.ts", dependencies: ["socle"], use: { ...devices["Desktop Chrome"] } },
    {
      name: "v7-contacts-details",
      testMatch: "v7-contacts-details.spec.ts",
      dependencies: ["socle"],
      use: { ...devices["Desktop Chrome"] },
    },
    { name: "v7-relations", testMatch: "v7-relations.spec.ts", dependencies: ["socle"], use: { ...devices["Desktop Chrome"] } },
    // Étape 16A : conversations privées de Slack et leurs fils de réponses ; le lot 2 branche Slack.
    { name: "v7-slack", testMatch: "v7-slack.spec.ts", dependencies: ["lot-2"], use: { ...devices["Desktop Chrome"] } },
    // Étape 16D : importer des contacts depuis un fichier.
    { name: "contacts-import", testMatch: "contacts-import.spec.ts", dependencies: ["socle"], use: { ...devices["Desktop Chrome"] } },
    // Étape 16B : filtres à plusieurs valeurs, portrait d'un groupe.
    {
      name: "v7-messages-filtres",
      testMatch: "v7-messages-filtres.spec.ts",
      dependencies: ["socle"],
      use: { ...devices["Desktop Chrome"] },
    },
    // Étape 15B : tri, regroupement, projet proposé, onglet Communication d'un projet.
    {
      name: "v7-messages-classement",
      testMatch: "v7-messages-classement.spec.ts",
      dependencies: ["socle"],
      use: { ...devices["Desktop Chrome"] },
    },
    // Étape 17D : traduire un message, un fil, une réponse.
    {
      name: "v7-messages-traduction",
      testMatch: "v7-messages-traduction.spec.ts",
      dependencies: ["socle"],
      use: { ...devices["Desktop Chrome"] },
    },
    // Téléphone (audit du 27/12/2026) : onglets sur une ligne, Mails et Messages ouverts sur leur contenu.
    { name: "telephone", testMatch: "telephone.spec.ts", dependencies: ["socle"], use: { ...devices["Desktop Chrome"] } },
    // Étape 15A : messages enregistrés, citations, filtres d'un groupe, projets secondaires.
    {
      name: "v7-messages-enregistres",
      testMatch: "v7-messages-enregistres.spec.ts",
      dependencies: ["socle"],
      use: { ...devices["Desktop Chrome"] },
    },
    // Fiches proposées (29/12/2026) : créer, relier, écarter les personnes sans fiche.
    { name: "contacts-proposes", testMatch: "contacts-proposes.spec.ts", dependencies: ["socle"], use: { ...devices["Desktop Chrome"] } },
    // Contacts (2 janvier 2027) : surnom, étoiles, fusion à la main, liens et groupes.
    { name: "contacts-fiches", testMatch: "contacts-fiches.spec.ts", dependencies: ["socle"], use: { ...devices["Desktop Chrome"] } },
    // Étape 14C : opérations de Finances d'une personne, proches reliés.
    { name: "v7-contacts-liens", testMatch: "v7-contacts-liens.spec.ts", dependencies: ["socle"], use: { ...devices["Desktop Chrome"] } },
    // Logos des plateformes (29/12/2026) : pastille d'une conversation, avec et sans logo déposé.
    { name: "messages-logos", testMatch: "messages-logos.spec.ts", dependencies: ["socle"], use: { ...devices["Desktop Chrome"] } },
    // « SYLAS propose » (31/12/2026) : un rendez-vous lu dans une conversation, ajouté à l'agenda ou ignoré.
    {
      name: "messages-rendez-vous",
      testMatch: "messages-rendez-vous.spec.ts",
      dependencies: ["socle"],
      use: { ...devices["Desktop Chrome"] },
    },
    // Étape 14B : photo d'une personne.
    { name: "v7-contacts-photos", testMatch: "v7-contacts-photos.spec.ts", dependencies: ["socle"], use: { ...devices["Desktop Chrome"] } },
    // Étape 10D : recette transversale (parcours de référence, largeurs, zoom, thème sombre, contenus difficiles).
    { name: "v7-recette", testMatch: "v7-recette.spec.ts", dependencies: ["socle"], use: { ...devices["Desktop Chrome"] } },
    // Projet ouvert : onglets, dernière visite, feuille de route, versements par mois.
    { name: "projet-onglets", testMatch: "projet-onglets.spec.ts", dependencies: ["socle"], use: { ...devices["Desktop Chrome"] } },
    // Filet de sécurité : code périmé après une mise à jour, avis du navigateur, coupure de réseau.
    { name: "mise-a-jour-code", testMatch: "mise-a-jour-code.spec.ts", dependencies: ["socle"], use: { ...devices["Desktop Chrome"] } },
    // Audit de vitesse : plafond du code d'une page simple (fenêtre de rédaction chargée à la demande).
    { name: "code-leger", testMatch: "code-leger.spec.ts", dependencies: ["socle"], use: { ...devices["Desktop Chrome"] } },
    // Audit de vitesse : une case cochée se voit avant la réponse du serveur ; un refus la remet.
    { name: "cases-immediates", testMatch: "cases-immediates.spec.ts", dependencies: ["socle"], use: { ...devices["Desktop Chrome"] } },
    // Vitesse : aucun lien ne précharge sa page (33 à 50 requêtes inutiles par page avant le 27/12/2026).
    { name: "sans-prechargement", testMatch: "sans-prechargement.spec.ts", dependencies: ["socle"], use: { ...devices["Desktop Chrome"] } },
    // Étape 11A : spam, blocage, désabonnement, règles de classement, tous les résultats.
    { name: "v7-mails-regles", testMatch: "v7-mails-regles.spec.ts", dependencies: ["socle"], use: { ...devices["Desktop Chrome"] } },
    // Étape 13A : signature mise en forme, « Mon style personnel ».
    { name: "v7-mails-style", testMatch: "v7-mails-style.spec.ts", dependencies: ["socle"], use: { ...devices["Desktop Chrome"] } },
    // Streameo : la liste « À voir ».
    { name: "streameo-a-voir", testMatch: "streameo-a-voir.spec.ts", dependencies: ["socle"], use: { ...devices["Desktop Chrome"] } },
    // Homestead : aperçu du plan sur la vue d'ensemble.
    { name: "homestead-apercu", testMatch: "homestead-apercu.spec.ts", dependencies: ["socle"], use: { ...devices["Desktop Chrome"] } },
    // Étape 11B : suggestions « Important ».
    { name: "v7-mails-important", testMatch: "v7-mails-important.spec.ts", dependencies: ["socle"], use: { ...devices["Desktop Chrome"] } },
    // Pages d'erreur (audit du 27/12/2026) : une page qui échoue montre l'écran de SYLAS, avec « Réessayer ».
    { name: "erreurs", testMatch: "erreurs.spec.ts", dependencies: ["socle"], use: { ...devices["Desktop Chrome"] } },
    // Vieux mails (27/12/2026) : limite d'âge dans « À traiter », ménage et annulation.
    { name: "mails-anciens", testMatch: "mails-anciens.spec.ts", dependencies: ["socle"], use: { ...devices["Desktop Chrome"] } },
    // Calisthénie (29/12/2026) : un onglet de Sport à part, figures, avancement et conseil de la semaine.
    { name: "sport-calisthenie", testMatch: "sport-calisthenie.spec.ts", dependencies: ["socle"], use: { ...devices["Desktop Chrome"] } },
    // Étape 12A : pièces à la demande et galerie (faux Beeper, même port que v7-releve).
    { name: "v7-messages-medias", testMatch: "v7-messages-medias.spec.ts", dependencies: ["socle"], use: { ...devices["Desktop Chrome"] } },
    // Étape 12B : recherche de fichiers et rangement d'une pièce.
    { name: "v7-fichiers", testMatch: "v7-fichiers.spec.ts", dependencies: ["socle"], use: { ...devices["Desktop Chrome"] } },
    // Étape 12C : promesses, changements de programme, décisions.
    {
      name: "v7-engagements",
      testMatch: "v7-engagements.spec.ts",
      dependencies: ["socle"],
      use: { ...devices["Desktop Chrome"] },
    },
    { name: "v7-suivis", testMatch: "v7-suivis.spec.ts", dependencies: ["socle"], use: { ...devices["Desktop Chrome"] } },
    // Plan unique 45 : recette des 18 vues sur les données de démonstration, en dernier (elle sème la démonstration).
    { name: "recette", testMatch: "recette.spec.ts", dependencies: ["captures", "plan-07"], use: { ...devices["Desktop Chrome"] } },
  ],
  webServer: {
    // Même serveur autonome que l'image Docker (scripts/serve-standalone.mjs).
    // SYLAS_E2E_SKIP_BUILD=1 réutilise la dernière construction (relances rapides en local).
    command: process.env.SYLAS_E2E_SKIP_BUILD ? "npm start" : "npm run build && npm start",
    url: `${BASE_URL}/api/health`,
    reuseExistingServer: false,
    timeout: 300_000,
    stdout: "ignore",
    stderr: "pipe",
    env: {
      PORT: String(PORT),
      HOSTNAME: "localhost",
      SYLAS_BUILD_DIR: ".next-e2e",
      SYLAS_URL: BASE_URL,
      DATABASE_URL: process.env.SYLAS_E2E_DATABASE_URL ?? "postgresql://sylas@127.0.0.1:1/base-e2e-absente",
      BETTER_AUTH_SECRET: "secret-e2e-uniquement-0123456789abcdefghij",
      SYLAS_ENCRYPTION_KEYS: E2E_ENCRYPTION_KEYS,
      SYLAS_SETUP_TOKEN: E2E_SETUP_TOKEN,
      // Pas de notifications push pendant les tests (variables vides = désactivées).
      VAPID_PUBLIC_KEY: "",
      VAPID_PRIVATE_KEY: "",
      VAPID_SUBJECT: "",
      // Lot 2 : Claude et la météo sont de faux services locaux ; la clé Claude est saisie dans Réglages › IA par le test.
      SYLAS_ANTHROPIC_BASE_URL: E2E_FAKE_AI_URL,
      SYLAS_WEATHER_BASE_URL: E2E_FAKE_WEATHER_URL,
      ANTHROPIC_API_KEY: "",
      // Étape 17B : le web dit seulement qu'un moteur est réglé ; le test joue le worker contre un faux moteur.
      SYLAS_TRANSCRIPTION_URL: "http://127.0.0.1:9",
      // Lot 6 : sans fond de carte, Voyages › Carte montre la liste des lieux ; avec
      // SYLAS_E2E_MAP_DIR=<dossier> (runbook carte-sur-le-nas.md), le parcours vérifie la carte elle-même.
      SYLAS_MAP_DIR: process.env.SYLAS_E2E_MAP_DIR ?? "",
      // Lot 8 : fiches et couvertures des livres scannés, par une fausse Open Library locale.
      SYLAS_OPENLIBRARY_URL: E2E_FAKE_OPENLIBRARY_URL,
      // Lot 20 : horaires des trains par un faux iRail local.
      SYLAS_IRAIL_URL: E2E_FAKE_IRAIL_URL,
      // Lot 20 : Slack par une fausse API locale (l'adresse est gardée dans le connecteur au branchement).
      SYLAS_SLACK_API_URL: `${E2E_FAKE_SLACK_URL}/api`,
      // Lot 20 : Body Battery et VFC par une fausse API personnelle de Garmin.
      SYLAS_GARMIN_API_URL: E2E_FAKE_GARMIN_URL,
      // Itinéraires Google (ADR 0086) : une fausse API Routes locale.
      SYLAS_GOOGLE_ROUTES_URL: E2E_FAKE_GOOGLE_ROUTES_URL,
      // V7, étape 17D : le traducteur local est « installé » ; seul son parcours le démarre.
      SYLAS_TRANSLATION_URL: E2E_FAKE_TRANSLATOR_URL,
      LOG_LEVEL: "warn",
    },
  },
});
