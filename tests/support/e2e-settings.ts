/**
 * Réglages partagés par playwright.config.ts et les tests de bout en bout.
 * Valeurs de test uniquement : elles sont publiques et ne protègent rien.
 */
export const E2E_PORT = 3100;
/** « localhost » et non 127.0.0.1 : les passkeys exigent un nom de domaine. */
export const E2E_BASE_URL = `http://localhost:${E2E_PORT}`;
export const E2E_SETUP_TOKEN = "jeton-installation-e2e-uniquement-0123456789";
