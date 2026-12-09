# Lot 08 — Inventaire

- **Branche** : `lot-08-inventaire` (partie de `lot-07-notes-homestead` : la pull request se fusionne **après** celles des lots 05, 06 et 07)
- **Livré le** : 3 décembre 2026, pour recette
- **Module** : Inventaire digital (difficulté 2/5, urgence 2/5)
- **Plan directeur** : « bibliothèque, objets, collections, wishlist, prêts et papiers d'identité ». Sources : Open Library, Documents (coffre et Paperless), Finances, CRM, bases Notion « Library » et « Wishlist ».
- **Choix d'Alex au démarrage** : le **scan du code-barres à la caméra** avec l'ISBN tapé en secours ; importer **Library et Wishlist** ; pour l'assurance, **une liste par pièce et son export PDF** ; pour les prêts, **un rappel et la fiche du contact**.

## Périmètre livré

| Fonction                                                                                    | Où dans le code                                                                                 | Où dans l'interface                    |
| ------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- | -------------------------------------- |
| Scan du code-barres à la caméra (iPhone, Mac), ISBN tapé en secours                         | `src/components/inventory/isbn-scanner.tsx` (ZXing), `BookAdd` (`forms.tsx`)                    | Inventaire › Livres                    |
| Fiche et couverture par l'ISBN (Open Library), fiche à la main sinon, sans doublon          | `src/domains/inventory/scan.ts`, `src/connectors/openlibrary.ts`, `/api/inventaire/livres/isbn` | Inventaire › Livres                    |
| Livres : état, note, dates de lecture posées seules, étagère, couverture, recherche         | `src/domains/inventory/books.ts`                                                                | Livres, fiche d'un livre               |
| Livres lus dans le Hall of Fame (récap, objectif « Livres lus »)                            | `booksReadBetween` (`books.ts`), `src/domains/halloffame/recap.ts`, `goals.ts`                  | Hall of Fame                           |
| Objets : pièce, catégorie, collection, marque, modèle, série, prix, valeur, garantie, photo | `src/domains/inventory/objects.ts`                                                              | Inventaire › Objets, fiche d'un objet  |
| Facture reliée (coffre ou Paperless), achat relié (transaction d'Actual, propositions)      | `attachDocument`, `objectPurchase`, `linkPurchase` (`objects.ts`)                               | Fiche d'un objet                       |
| Wishlist, « Je l'ai » qui crée l'objet                                                      | `src/domains/inventory/wishes.ts`                                                               | Inventaire › Wishlist                  |
| Prêts (prêté ou emprunté) à une fiche du CRM ou à un nom, tâche de rappel, « C'est rendu »  | `src/domains/inventory/loans.ts`                                                                | Fiche d'un livre ou d'un objet, Prêts  |
| « Fin de garantie », « Prêts en retard »                                                    | `src/automations/inventory-reminders.ts`                                                        | Tâches, notifications, Automatisations |
| Page pour l'assurance (par pièce, photo, totaux), impression en PDF                         | `src/app/(owner)/inventaire/assurance/page.tsx`                                                 | Inventaire › Assurance                 |
| Papiers d'identité et leurs échéances (lus dans le coffre)                                  | `listDocuments` (catégorie `identite`, lot 3)                                                   | Inventaire, Documents                  |
| Vue d'ensemble et panneau du cockpit (lectures, prêts, retards, garanties)                  | `src/app/(owner)/inventaire/page.tsx`, `src/app/(owner)/page.tsx`                               | Inventaire, cockpit                    |
| Import Notion de la bibliothèque et de la wishlist                                          | `src/connectors/notion/inventory.ts`, `scripts/import-notion.ts`                                | `npm run import:notion` (runbook)      |

## Décisions prises dans ce lot

- [ADR 0034](../decisions/0034-inventaire.md) — Fiche par l'ISBN chez Open Library (seul l'ISBN part, depuis le serveur), couverture rangée en base ; scan dans la page avec ZXing, `Permissions-Policy: camera=(self)` ; facture = document relié, achat = transaction reliée ; prêt avec date = tâche reliée ; papiers d'identité laissés au coffre ; assurance = page imprimable.
- **Modifications partielles** : `patchOf` (`src/lib/patch.ts`) fait les schémas de modification sans valeurs par défaut. Le défaut a été trouvé ici (un PATCH de livre remettait son état à « à lire ») et existait au lot 7 sur les espaces et les plantes du Homestead : il y est corrigé dans la pull request du lot 7.

## Modèle de données

- **0024_inventaire** : `books`, `inventory_objects`, `wishes`, `loans` ; la mesure `books` s'ajoute à `life_goals`.
- Nouveau type d'élément : `wish` (`book` et `object` existaient au catalogue).
- Nouveaux événements : `inventory.book_added`, `inventory.book_status`, `inventory.object_saved`, `inventory.image_changed`, `inventory.wish_saved`, `inventory.wish_obtained`, `inventory.loan_opened`, `inventory.loan_closed`, `inventory.loan_overdue`, `inventory.warranty_reminded`, `import.notion_inventory_completed`.
- Nouvelles actions d'audit : `inventory.book_removed`, `inventory.object_removed`, `inventory.wish_removed`.
- Deux règles au centre d'automatisations (41 au total) : « Fin de garantie » (8 h 25), « Prêts en retard » (18 h 05). Aucune ne demande Claude.

Détail par table : [ARCHITECTURE.md](../ARCHITECTURE.md#modèle-de-données-lot-08), [src/domains/inventory/README.md](../../src/domains/inventory/README.md).

## Nouvelles dépendances

| Paquet           | Version exacte | Pourquoi                                                                                               |
| ---------------- | -------------- | ------------------------------------------------------------------------------------------------------ |
| `@zxing/browser` | 0.2.1          | Lire le code-barres d'un livre à la caméra, dans la page (Safari sur iPhone n'a pas `BarcodeDetector`) |
| `@zxing/library` | 0.23.0         | Le décodeur sous `@zxing/browser` (EAN-13), à la version qu'il attend                                  |

Sous licence Apache 2.0, sans dépendance de plus ; chargés seulement quand Alex ouvre la caméra. `npm audit --omit=dev` : 0 vulnérabilité.

## Mise à jour sur le NAS

Dans le dossier `deploy/` du NAS, après la fusion (lots 05, 06 et 07 d'abord) et `git pull` :

1. `docker compose build` puis `docker compose up -d` (migration 0024).
2. Rien à brancher : Open Library est public et sans clé (`SYLAS_OPENLIBRARY_URL=off` dans `deploy/.env` pour le couper).
3. L'import Notion : [importer-depuis-notion.md](../runbooks/importer-depuis-notion.md#bibliothèque-et-wishlist-lot-8) (essai, puis `--appliquer`).
4. Sur l'iPhone, autoriser la caméra pour SYLAS au premier scan (Safari le demande).

## Ce qui n'est volontairement pas dans ce lot

- **Recherche d'un livre par son titre** chez Open Library : l'ISBN est sans ambiguïté, le titre non ; la fiche à la main reste.
- **Suivi des prix des envies** : les boutiques l'interdisent souvent.
- **Export PDF généré par le serveur** : l'impression du navigateur enregistre en PDF.
- **Papiers d'identité dans l'Inventaire** : ils restent au coffre (chiffrés, avec leur rappel).

## Limites connues

- ~~Un livre importé de Notion n'a pas d'ISBN : le scanner ensuite en crée un second.~~ Corrigé le 9 décembre 2026 : le scan propose la fiche existante et la complète ([évolution](../evolutions/2026-12-09-c-biblio-doublons-au-scan.md)).
- Les couvertures d'Open Library ne sont pas mises à jour après l'ajout ; on peut les remplacer à la main.
- La caméra demande HTTPS (c'est le cas derrière Caddy) ; sans caméra, l'ISBN se tape.
- Le scan n'est pas testé automatiquement (pas de caméra dans le navigateur de test) : il se vérifie sur l'iPhone.

## Recette

Liste complète : [VERIFICATION-08.md](../recette/VERIFICATION-08.md).
