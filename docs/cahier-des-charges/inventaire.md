# Inventaire digital

| Lot | Difficulté | Urgence | État                       | Identifiant  |
| --- | ---------- | ------- | -------------------------- | ------------ |
| 8   | 2/5        | 2/5     | Livré, en recette (lot 08) | `inventaire` |

Bibliothèque, objets, collections, wishlist, prêts et papiers d'identité.

## Fonctionnalités

- Bibliothèque (scan ISBN). — **Livré** ([ADR 0034](../decisions/0034-inventaire.md)) : scan du code-barres à la caméra (iPhone ou Mac) ou ISBN tapé ; fiche et couverture lues chez Open Library, fiche à la main sinon ; état de lecture, note, dates, étagère ; les livres lus comptent pour le Hall of Fame.
- Objets et outils avec garantie et valeur pour l'assurance. — **Livré** : pièce, catégorie, marque, modèle, numéro de série, prix, valeur, garantie, photo ; facture reliée (coffre ou Paperless) ; achat relié (Actual) ; page pour l'assurance par pièce, imprimable en PDF.
- Collections, wishlist. — **Livré** : collection libre sur chaque objet (filtre) ; wishlist avec prix, priorité et lien, « Je l'ai » qui crée l'objet.
- Prêts d'objets. — **Livré** : livre ou objet, prêté ou emprunté, à une fiche du CRM ou à un nom ; tâche de rappel à la date de retour ; « C'est rendu » ; historique.
- Papiers d'identité et leurs échéances. — **Livré** : ils restent dans le coffre chiffré (Documents, catégorie « identité », rappel d'échéance) ; l'Inventaire les montre et renvoie vers le coffre.

## Données et connecteurs

Open Library (fiche et couverture par l'ISBN, `SYLAS_OPENLIBRARY_URL`), Documents (coffre et Paperless), Finances (transactions d'Actual), CRM (fiches des personnes). Import Notion : « Library » (ou « My Library ») et « Wishlist » (`npm run import:notion -- --bibliotheque … --wishlist …`).

## Automatisations

| Automatisation  | Déclencheur → résultat                                                                  | Lot | État  |
| --------------- | --------------------------------------------------------------------------------------- | --- | ----- |
| Fin de garantie | Garantie qui finit dans moins de 30 jours → tâche une semaine avant, une fois par date  | 8   | Livré |
| Prêts en retard | Date de retour passée → notification une fois (sans titre ni nom), la tâche existe déjà | 8   | Livré |

Aucune ne demande rien à Claude.

## Éléments

Types inscrits dans la table `items` (catalogue `src/lib/items/kinds.ts`) : `book` (Livre), `object` (Objet), `wish` (Envie).

## Liens avec les autres modules

Documents (factures, papiers d'identité), Finances (achat relié), CRM (prêts), Tâches (rappels de prêt et de garantie), Hall of Fame (livres lus), Cockpit (lectures, prêts, garanties).

## Notes

Papiers d'identité : champs chiffrés (coffre), jamais envoyés à Claude. Rien de l'inventaire n'est envoyé à Claude.

## Points ouverts

- Pas de recherche de livre par titre chez Open Library : l'ISBN est sans ambiguïté, le titre non.
- Pas de suivi de prix des envies : les boutiques l'interdisent souvent.

## Contrat du module

Détail technique : [src/domains/inventory/README.md](../../src/domains/inventory/README.md).

- **Tables** (migration 0024) : `books`, `inventory_objects`, `wishes`, `loans` ; nouvelle mesure `books` pour les objectifs du Hall of Fame.
- **Événements émis** : `inventory.book_added`, `inventory.book_status`, `inventory.object_saved`, `inventory.image_changed`, `inventory.wish_saved`, `inventory.wish_obtained`, `inventory.loan_opened`, `inventory.loan_closed`, `inventory.loan_overdue`, `inventory.warranty_reminded`, `import.notion_inventory_completed`, plus `item.*` et `link.*`.
- **Événements écoutés** : aucun (les deux règles sont planifiées).
- **Écrans** : `/inventaire`, `/inventaire/livres` (+ `/[id]`), `/inventaire/objets` (+ `/[id]`), `/inventaire/wishlist`, `/inventaire/prets`, `/inventaire/assurance`, panneau « Inventaire » du cockpit.
- **Routes** : `/api/inventaire/livres` (+ `/isbn`, `/[id]`, `/[id]/couverture`), `/api/inventaire/objets` (+ `/[id]`, `/[id]/photo`, `/[id]/documents`, `/[id]/documents/[documentId]`, `/[id]/achat`, `/[id]/achat/[transactionId]`), `/api/inventaire/envies` (+ `/[id]`, `/[id]/obtenue`), `/api/inventaire/prets` (+ `/[id]/retour`).
- **Tests** : `tests/unit/inventaire.test.ts`, `tests/integration/inventaire.integration.ts`, parcours E2E « lot-8 » (fausse Open Library : `tests/support/fake-openlibrary.ts`).
