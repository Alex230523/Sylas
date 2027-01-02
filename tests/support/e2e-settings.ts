/**
 * Réglages partagés par playwright.config.ts, tests/support/e2e-run.ts et les
 * tests de bout en bout. Valeurs de test uniquement : elles sont publiques et
 * ne protègent rien.
 */
export const E2E_PORT = 3100;
/** « localhost » et non 127.0.0.1 : les passkeys exigent un nom de domaine. */
export const E2E_BASE_URL = `http://localhost:${E2E_PORT}`;
export const E2E_SETUP_TOKEN = "jeton-installation-e2e-uniquement-0123456789";
/** Clé de chiffrement des champs sensibles du serveur de test ; les tests la connaissent pour jouer le worker. */
export const E2E_ENCRYPTION_KEYS = "e2e:AAECAwQFBgcICQoLDA0ODxAREhMUFRYXGBkaGxwdHh8=";

/**
 * Faux services lancés par tests/support/e2e-run.ts avant Playwright (lot 2) :
 * SYLAS n'appelle jamais Claude, Open-Meteo ni une vraie application pendant
 * les tests.
 */
export const E2E_FAKE_AI_URL = "http://127.0.0.1:3101";
export const E2E_FAKE_WEATHER_URL = "http://127.0.0.1:3102";
export const E2E_FAKE_APP_URL = "http://127.0.0.1:3103";
/** Faux serveur d'Actual Budget (lot 4) : son API HTTP de branchement (version, connexion, budgets). */
export const E2E_FAKE_ACTUAL_URL = "http://127.0.0.1:3104";
/** Fausse Open Library (lot 8) : fiches et couvertures de livres fictifs. */
export const E2E_FAKE_OPENLIBRARY_URL = "http://127.0.0.1:3105";
/** Faux iRail (lot 20) : gares, trajets et perturbations fictifs de la SNCB. */
export const E2E_FAKE_IRAIL_URL = "http://127.0.0.1:3106";
/** Fausse API de Slack (lot 20) : un espace fictif, des messages qui attendent Alex. */
export const E2E_FAKE_SLACK_URL = "http://127.0.0.1:3107";
/** Fausse API personnelle de Garmin (lot 20) : Body Battery et VFC fictives. */
export const E2E_FAKE_GARMIN_URL = "http://127.0.0.1:3108";
/** Traducteur local (V7, étape 17D) : le vrai serveur de deploy/traduction, lancé par son parcours avec un moteur inventé. */
export const E2E_FAKE_TRANSLATOR_URL = "http://127.0.0.1:3109";
/** Fausse API Routes de Google (ADR 0086) : durées fictives entre deux adresses. */
export const E2E_FAKE_GOOGLE_ROUTES_URL = "http://127.0.0.1:3110";
/** Budgets que ce faux serveur annonce (fictifs). */
export const E2E_ACTUAL_BUDGETS = {
  perso: { groupId: "e2e-perso-0000-0000-000000000001", name: "Perso (e2e)" },
  tigerstorm: { groupId: "e2e-tigerstorm-0000-000000000002", name: "Tigerstorm (e2e)" },
} as const;

/**
 * Session du propriétaire, enregistrée à la fin de tests/e2e/socle.spec.ts et
 * reprise par les parcours suivants (projets Playwright dépendants). Dans
 * test-results/, ignoré par Git et vidé à chaque lancement.
 */
export const E2E_OWNER_STATE = "test-results/e2e-proprietaire.json";
