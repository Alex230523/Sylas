# 2026-12-24 — A — Style Givre, lots 3B et 3C : projet ouvert et Notes

Suite du style « Givre » ([ADR 0057](../decisions/0057-style-givre.md)), d'après les maquettes validées par Alex.

## Ce qui change pour Alex

- **Un projet ouvert en page entière** (Tigerstorm, Prêt, Parasport Manager, Volte…) n'est plus un grand cadre
  blanc. L'en-tête est une carte à la couleur du projet, avec le nom en grand ; « À faire », « Indicateurs »,
  « Défraiements », « Finances »… sont chacune une carte en verre. Les tuiles de chiffres sont en verre : la
  couleur du projet n'y est qu'un liseré, et les revenus et dépenses gardent leur couleur dans le chiffre.
  La fenêtre ouverte depuis Aujourd'hui ne change pas.
- **Notes** : les projets et les catégories passent dans une colonne à droite, en liste, avec le nombre de notes.
  Les cartes de notes sont en verre. Sur iPhone, le classement reste au-dessus des cartes, en pastilles.
- **La liste des projets** (menu « Projets ») avait déjà ses cartes en verre depuis le lot 2B.

## Pas dans ce lot

Ce que la maquette du projet ouvert montre et que SYLAS ne sait pas encore faire : les onglets (Vue d'ensemble,
Tâches, Mails…), « Depuis ta dernière visite » dans la page, la santé technique, la feuille de route et la courbe
des revenus. Ce sont des fonctions nouvelles : à valider une par une avant de les coder.

## Technique

- `src/app/(owner)/projets/[id]/page.tsx` : `.project-page` au lieu de `.panel`.
- `src/app/(owner)/notes/page.tsx` : `.notes-layout` ; les deux listes de filtres gardent leurs noms
  (« Projets », « Catégories ») et leurs liens.
- `src/app/globals.css` : styles de `.project-page` et de `.notes-layout`, cartes de notes.
- Aucune migration, aucune dépendance, aucune donnée nouvelle.

## Tests

- `tests/e2e/givre-projet-notes.spec.ts` (projet `givre-projet-notes`) : le projet sans grand cadre, ses cartes
  arrondies, le titre ; le classement des notes à droite puis au-dessus sur téléphone ; pas de débordement ;
  accessibilité.
