# 0001 — Même stack et même méthode que Powerchair Manager

- **Date** : 2026-10-31
- **Statut** : Acceptée
- **Lot** : 00

## Contexte

SYLAS doit durer des décennies et être construit par Alex avec des agents de code. Powerchair Manager (PCM) a déjà prouvé une stack et une méthode de travail : cahier des charges, lots, recette, évolutions.

## Décision

- **Next.js 16** (App Router) et **React 19** pour les écrans, **TypeScript strict** (`noUncheckedIndexedAccess`), **Node.js 22**.
- **PostgreSQL 18** avec le pilote `pg`, sans ORM ([ADR 0003](0003-postgresql-sans-orm.md)).
- **Better Auth** pour l'authentification ([ADR 0008](0008-authentification.md)), **Zod** pour valider toute entrée.
- Workers en TypeScript exécutés par **tsx**, sans étape de compilation.
- **Vitest** (unitaires, intégration) et **Playwright** (bout en bout) ([ADR 0013](0013-strategie-de-tests.md)).
- Versions exactes dans `package.json`, `package-lock.json` commité, `npm ci` partout.
- Méthode PCM : un lot = une branche = une pull request, recette par Alex avant le lot suivant ; fiches d'évolution ; **en plus** des fiches de décision (ADR) et des runbooks de secours.

## Conséquences

- Alex connaît déjà ces outils ; les agents de code les écrivent bien ; le code et les conventions de PCM (encodeur QR, migrateur, scripts de CI) se réutilisent.
- Next.js 16 change beaucoup entre versions : `AGENTS.md` impose de lire la documentation embarquée (`node_modules/next/dist/docs`) avant d'écrire du code Next.
- **Node.js 22 arrive en fin de vie en avril 2027** : le passage à la LTS suivante est inscrit comme évolution à faire avant cette date ([evolutions](../evolutions/README.md)).

## Alternatives écartées

- Une stack différente « plus moderne » : perdrait l'expérience de PCM sans gain mesurable pour un usage personnel.
- Une application native iOS : coûteuse à maintenir seul, et la PWA suffit ([ADR 0011](0011-pwa-et-notifications.md)).
- Un outil sans code (Notion, n8n seul) : pas de base unique reliée, pas de contrôle de la sécurité ni de la portabilité.
