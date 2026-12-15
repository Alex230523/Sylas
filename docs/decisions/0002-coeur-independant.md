# 0002 — Un cœur indépendant de Next.js

- **Date** : 2026-10-31
- **Statut** : Acceptée ; complétée par [0045](0045-couche-d-actions.md) le 2026-12-15 (une couche d'actions, seule porte vers les données)
- **Lot** : 00

## Contexte

Un framework web change tous les deux ou trois ans ; les données et les règles d'Alex doivent survivre à plusieurs générations d'écrans. Le worker, les migrations et les scripts doivent aussi utiliser la même logique que le web, sans démarrer Next.js.

## Décision

- La logique vit en **TypeScript pur** dans `src/lib` (socle), `src/domains` (modules), `src/connectors`, `src/automations`, `src/ai`, et les `scripts`.
- Ces dossiers n'importent **jamais** `next`, `react`, `server-only`, ni `src/app`, `src/components`, `src/server`. Une règle ESLint (`no-restricted-imports`, `eslint.config.mjs`) fait échouer la CI sinon.
- La colle avec Next.js est isolée dans `src/server` (session, runtime partagé, outils HTTP) et `src/app` (pages et routes minces).
- Les fonctions du cœur reçoivent leur connexion en paramètre (`db: Queryable`) : testables avec une vraie base, utilisables par le web, le worker et les scripts.

## Conséquences

- Changer d'interface (ou ajouter une app native, un serveur MCP, une API) ne touche pas au cœur.
- L'image Docker `worker` ne contient que le cœur, exécuté par tsx.
- Un peu de rigueur : une route qui « fait juste une requête » doit quand même passer par une fonction du cœur.

## Alternatives écartées

- Logique dans les Server Actions et les routes : rapide au début, impossible à réutiliser par le worker et à tester sans Next.
- Un paquet séparé (monorepo) pour le cœur : plus de cérémonie pour un seul développeur ; la règle ESLint donne la même garantie.
