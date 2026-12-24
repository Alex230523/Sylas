# 2026-12-24 — D — Style Givre, lot 6 : fiches et Hall of Fame

Dernier lot du style « Givre » ([ADR 0057](../decisions/0057-style-givre.md)).

## Ce qui change pour Alex

- **Le titre d'une fiche** — une tâche, un rendez-vous, un voyage, un livre, un objet, un projet de tâches — a la
  même écriture que le titre d'une page, un cran plus petit (30 px). Avant, ces sept pages avaient un petit titre
  de 24 px écrit à la main dans chacune.
- **Hall of Fame** : un trophée est une tuile en verre aux coins arrondis, avec un liseré ambre, au lieu d'un cadre
  carré.

## Ce qui n'a rien demandé

Maison, Courses, Inventaire, Bibliothèque, Homestead, Documents, Voyages, Streameo et les Réglages sont faits de
blocs `.panel` : ils sont en verre depuis le socle (lot 1), et les bandeaux et tuiles depuis le lot 5. Relus un
par un sur les captures : rien à reprendre.

## Reste, à valider par Alex avant de coder

Les nouveautés des maquettes de ces pages sont des fonctions, pas du style : rayons et « mode magasin » des
Courses, couvertures des livres, aperçu du plan 3D dans Homestead, images et barre de préparation des Voyages,
« À voir » de Streameo, catégorie proposée au dépôt d'un document.

## Technique

- Sept pages de fiche : `className="page-title detail-title"` au lieu d'une taille en ligne.
- `src/app/globals.css` : `.detail-title`, `.trophies li`.
- Aucune migration, aucune dépendance.

## Tests

- `tests/e2e/givre-fiches.spec.ts` (projet `givre-fiches`) : taille et graisse du titre d'une fiche, pas de
  débordement sur téléphone avec un titre long, tuile de trophée, accessibilité.
