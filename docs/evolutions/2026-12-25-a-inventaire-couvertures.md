# 2026-12-25 — A — Inventaire : les couvertures sur la vue d'ensemble

Fonction nouvelle des maquettes, validée par Alex le 24 décembre (page « À valider » du canevas, planche Inventaire).

## Ce qui change pour Alex

- Sur la vue d'ensemble de l'Inventaire, le bloc « En cours de lecture » (une liste de titres) devient
  **Bibliothèque** : six livres au plus, **avec leur couverture** — les lectures en cours d'abord, puis les derniers
  ajoutés. Sous chaque couverture : le titre et l'état (« en cours », « à lire »…). Un livre sans couverture montre
  l'initiale de son titre.
- Le compte des livres et un lien « Voir en 3D » (la bibliothèque en 3D) sont dans l'en-tête du bloc.

## Choix

- Les couvertures existaient déjà dans la liste « Livres » et sur la fiche d'un livre : rien de neuf à stocker.
  Aucune migration, aucune dépendance.
- Six livres : c'est un aperçu. La liste complète reste dans « Livres ».

## Technique

- `featuredBooks` (`src/domains/inventory/format.ts`, pur), `src/app/(owner)/inventaire/page.tsx`,
  `.cover-row` et `.cover-title` dans `src/app/globals.css`.

## Tests

- Unitaire : `tests/unit/inventaire-featured.test.ts`.
- Bout en bout : `tests/e2e/inventaire-couvertures.spec.ts` (projet `inventaire-couvertures`).
