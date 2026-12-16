<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# Règles du projet SYLAS (pour les agents de code)

SYLAS est la plateforme de gestion personnelle d'Alex, hébergée sur une machine à lui (son Mac, un serveur européen, puis son NAS) et joignable uniquement par Tailscale. Avant d'écrire du code, lire [docs/MASTERPLAN.md](docs/MASTERPLAN.md) (mission, contraintes non négociables, état, prochaines étapes), [README.md](README.md), [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) et le README du dossier touché.

## Langue

- Documentation, commentaires, messages d'interface, messages d'erreur et commits : **en français**, phrases simples.
- Noms dans le code (variables, fonctions, tables, colonnes) : en anglais. Chemins d'URL visibles : en français (`/reglages/securite`).
- Un commentaire explique **pourquoi**, pas ce que la ligne fait déjà.

## Architecture (à respecter)

1. Le cœur (`src/lib`, `src/domains`, `src/connectors`, `src/automations`, `src/ai`, `src/actions`, `scripts`) n'importe **jamais** Next.js, React, `server-only`, `src/app`, `src/components` ni `src/server`. ESLint le vérifie (ADR 0002).
2. Les fonctions du cœur reçoivent la connexion en paramètre (`db: Queryable`) et utilisent `withTransaction` : une fonction appelée avec un client de transaction s'exécute dans la transaction de l'appelant.
3. Une route API est mince : session (`requireOwnerApi`), `assertSameOrigin` sur toute modification, `readJson` + schéma Zod, appel au cœur, `json()` / `failure()`. Aucune logique métier dans `src/app`. Une écriture d'un module passé à la couche d'actions (ADR 0045 : tâches, agenda, finances, budget, santé, mails, CRM, page Maison, notes, voyages, journal, Hall of Fame, sport, inventaire, homestead, organisation, fenêtres de projet…) passe par `ownerAction(request, "module.verbe")` (ou `ownerUploadAction` pour un fichier) (`src/server/actions.ts`), qui fait tout cela d'un coup ; ESLint refuse l'appel direct. Un nouveau module écrit ses écritures comme des actions (`src/actions/README.md`).
4. Chaque page privée appelle `requireOwnerPage()` elle-même (une page de l'espace des proches, `requireMemberPage()`) ; la mise en page n'est pas une barrière de sécurité. Un proche (lot 16) n'a aucun droit sur les routes et pages d'Alex : `requireOwnerApi` lui répond 403. Une page ou une route d'un proche lit par `withMemberScope` (rôle `sylas_member`, Row-Level Security) : une nouvelle lecture d'espace choisit ses colonnes, et une nouvelle colonne ou table s'accorde au rôle par migration.
5. Toute modification de données émet son événement (`emitEvent`) **dans la même transaction**. Les charges utiles décrivent ce qui s'est passé, jamais le contenu (pas de titre, pas de donnée de santé).
6. Toute action sensible écrit dans le journal d'audit (`audit`), sans jamais y mettre de secret.
7. Requêtes SQL toujours paramétrées (`$1`, `$2`…). Pas d'ORM.
8. Un schéma de modification (PATCH) se tire du schéma de création avec `patchOf` (`src/lib/patch.ts`), jamais `.partial()` : avec Zod 4, `.partial()` garde les `.default()` et remet les champs absents à leur valeur par défaut. `tests/unit/patch-schemas.test.ts` le vérifie.

## Base de données

- Une migration appliquée ne se modifie **jamais** : nouvelle migration avec `npm run db:new <sujet>`. Pas de `BEGIN`/`COMMIT` dans les fichiers (le migrateur gère la transaction).
- Après une mise à jour de `better-auth` : `npm run db:check-auth`, et si besoin une nouvelle migration avec le SQL proposé.
- Les tables `audit_log` (ajout seul) et `events` (non modifiables) sont protégées par des triggers : ne pas les contourner.

## Sécurité

- Aucun secret dans Git, les logs, les tests ou les captures. Les secrets passent par `NOM_FILE` (Docker secrets) ou `.env.local`.
- Les champs sensibles (jetons de connecteurs, santé, papiers) sont chiffrés avec `encryptField` et un contexte propre à leur emplacement.
- Pas de nouvelle dépendance sans raison écrite dans la pull request ; versions exactes (`npm install --save-exact`).
- L'IA (lots suivants) ne reçoit jamais d'outil d'action quand elle lit un contenu externe (mail, document) : injection de prompt.

## Interface

- Design system « clair et calme » de [docs/DESIGN.md](docs/DESIGN.md) : classes de `src/app/globals.css`, composants de `src/components/hud.tsx`. Pas de bibliothèque d'interface.
- Accessibilité : WCAG 2.2 AA (axe dans les tests de bout en bout), un `h1` par page, focus visible, cibles de 44 px.
- Formulaires : `onSubmit={submitHandler(fn)}` (src/components/forms.ts), jamais `action={fn}` qui vide les champs après une erreur.

## Définition de « terminé »

- `npm run check` (lint, mise en forme Prettier, types, tests unitaires), `npm run test:integration` et, si l'interface ou l'authentification change, `npm run test:e2e` passent.
- Tests ajoutés pour tout comportement nouveau (unitaires pour le pur, intégration pour la base, bout en bout pour les parcours).
- Documentation à jour dans la même pull request : README du dossier, cahier des charges du module, runbook, ADR si une décision change.
- Pas de données personnelles réelles dans le code ni les tests (exemples fictifs, domaines `example.test`).
