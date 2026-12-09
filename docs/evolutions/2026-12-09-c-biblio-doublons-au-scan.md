# 2026-12-09 — C — Bibliothèque : plus de doublon au scan

## Périmètre

Inventaire › Livres et « Je range une étagère » : scanner un livre déjà là **sans ISBN** (importé de Notion, saisi à la main) ne crée plus de second livre. Aucune migration, aucune nouvelle dépendance.

## Ce qui a changé

- **Au scan**, quand l'ISBN est nouveau et qu'Open Library connaît le livre, SYLAS cherche parmi les livres sans ISBN un **même titre** (sans accents, ponctuation ni article de tête ; ou l'un qui commence l'autre, « Dune » et « Dune : tome 1 ») et, quand les deux fiches ont des auteurs, **un nom de famille commun** (« C. Exemple » et « Camille Exemple »). Rien n'est décidé seul : l'écran demande « c'est ce livre-ci ? ».
  - **Oui** : l'ISBN va sur la fiche existante, et ce qu'Open Library sait **remplit ce qui manque** (auteurs, éditeur, année, pages, sujets, couverture). Ce qu'Alex a saisi (titre, auteurs, notes, état, note) n'est jamais remplacé.
  - **Non** : un nouveau livre est créé, comme avant.
- **Où** : Inventaire › Livres (« Ajouter par l'ISBN », caméra ou ISBN tapé) et la fenêtre « Je range une étagère » d'un meuble (le scan attend la réponse, puis pose le livre au bout).
- **Code** : `sameBook`, `titleKey` (`format.ts`, purs) ; `isbnlessMatches`, `attachIsbn` et les options `attachTo` / `newBook` de `addBookByIsbn` (`scan.ts`) ; `SameBook` (`src/components/inventory/same-book.tsx`). Les routes `/api/inventaire/livres/isbn` et `/api/inventaire/rangement/scan` acceptent `attachTo` et `newBook`.
- **Événement** : `item.updated` (`fields: ["isbn"]`) quand une fiche reçoit son ISBN.

## Tests

- Unitaires (`same-book.test.ts`) : clé d'un titre, même livre (accents, article, auteur abrégé, tome), livres différents.
- Intégration (`inventaire.integration.ts`) : la question, « oui » qui complète sans rien remplacer, le même ISBN reconnu ensuite, une autre édition créée, « non » qui crée, une fiche qui a déjà un ISBN refusée, l'événement.
- Bout en bout (lot 8) : un livre importé sans ISBN, le scan qui pose la question, « oui » qui ouvre sa fiche avec l'ISBN ; axe sans violation.

## Reste à faire

- Rapprocher d'un coup tous les livres importés sans ISBN (recherche par titre chez Open Library) : écarté pour l'instant, le titre est ambigu (ADR 0034).
