/**
 * Remplace le paquet `server-only` dans les tests unitaires (vitest.config.ts).
 * Le vrai paquet lève une erreur hors du rendu serveur de React, ce qui
 * empêcherait de tester les outils de src/server en Node pur.
 */
export {};
