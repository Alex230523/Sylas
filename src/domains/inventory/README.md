# `src/domains/inventory` — module Inventaire (lot 8)

Bibliothèque, objets (valeur, garantie, photo, facture, achat), wishlist et prêts. Cahier des charges : [docs/cahier-des-charges/inventaire.md](../../../docs/cahier-des-charges/inventaire.md). Décision : [ADR 0034](../../../docs/decisions/0034-inventaire.md).

TypeScript pur comme tout le cœur (ADR 0002). Le module **lit** les Documents (factures, papiers d'identité) et les Finances (transactions d'Actual), lit les fiches du CRM et crée des tâches par les fonctions du module Tâches. Le Hall of Fame l'importe pour compter les livres lus (`booksReadBetween`). La fiche d'un livre vient du connecteur `src/connectors/openlibrary.ts` (branché par le port `BookSource` de `scan.ts`), l'import Notion de `src/connectors/notion/inventory.ts`, les règles de `src/automations/inventory-reminders.ts`.

## Fichiers

| Fichier      | Rôle                                                                                                                                                                                                                                          | Pur ? |
| ------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----- |
| `format.ts`  | ISBN (10 → 13, clés de contrôle), états et formats des livres, dates de lecture, catégories d'objets, état d'une garantie, totaux pour l'assurance, priorités des envies, état d'un prêt, type d'image d'après ses octets, libellés de Notion | oui   |
| `books.ts`   | Livres : ajout (un ISBN = un livre), modification (dates de lecture posées au changement d'état), couverture, retrait, liste et recherche, comptes, livres lus sur une période                                                                | non   |
| `scan.ts`    | « Ajouter par l'ISBN » : livre existant, ou fiche et couverture lues par la source (Open Library), ou raison de la fiche à la main (inconnu, indisponible, coupé)                                                                             | non   |
| `objects.ts` | Objets : création, modification, photo, retrait, liste (pièce, collection, recherche), factures reliées (`attached_to`), achat relié (`paid_by`) et achats proposés, garanties à rappeler                                                     | non   |
| `wishes.ts`  | Envies : création, modification, retrait, « Je l'ai » (objet créé et relié, `created_from`)                                                                                                                                                   | non   |
| `loans.ts`   | Prêts : ouvrir (tâche de rappel reliée à l'objet et à la personne), rendre (tâche cochée), en retard                                                                                                                                          | non   |

## Tables (migration 0024)

| Table               | Contenu                                                                                                                                                           |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `books`             | Un livre par élément `book` : ISBN-13 (unique), auteurs, éditeur, année, pages, format, état, note, dates de lecture, étagère, couverture (500 Ko au plus)        |
| `inventory_objects` | Un objet par élément `object` : catégorie, pièce, collection, marque, modèle, série, quantité, achat, prix, valeur, garantie (et dernier rappel), photo (5 Mo)    |
| `wishes`            | Une envie par élément `wish` : prix, adresse web, priorité, catégorie, date d'obtention et objet créé                                                             |
| `loans`             | Les prêts : élément prêté, sens (prêté, emprunté), fiche du CRM ou nom, dates, tâche de rappel, dernier avertissement de retard ; un seul prêt ouvert par élément |

## Événements

- **Émis** : `inventory.book_added` (source, format, état), `inventory.book_status`, `inventory.object_saved`, `inventory.image_changed` (couverture ou photo), `inventory.wish_saved`, `inventory.wish_obtained`, `inventory.loan_opened` (sens, avec ou sans date), `inventory.loan_closed` (en retard ou non), `inventory.loan_overdue`, `inventory.warranty_reminded`, `import.notion_inventory_completed`, plus `item.*` et `link.*`. Jamais un titre, un nom, un prix ni un numéro de série.
- **Audit** : `inventory.book_removed`, `inventory.object_removed`, `inventory.wish_removed`.
- **Écoutés** : aucun. « Fin de garantie » (8 h 25) et « Prêts en retard » (18 h 05) sont programmées.

## Règles

- Une image (couverture, photo) est acceptée d'après **ses octets** (JPEG, PNG, WebP), jamais d'après le type annoncé ; elle est servie avec `nosniff` et une CSP qui interdit tout.
- Un ISBN déjà présent rend le livre existant ; l'ajout prend un verrou consultatif pour que deux scans simultanés n'en fassent pas deux.
- Un livre importé de Notion garde ses dates telles quelles (« lu » sans date ne devient pas « lu aujourd'hui »).
- Les schémas de modification passent par `patchOf` : un champ absent reste absent.
- Rien de l'inventaire n'est envoyé à Claude.
