# 2026-12-24 — B — Style Givre, lot 4 : Mails, Messages et Contacts

Suite du style « Givre » ([ADR 0057](../decisions/0057-style-givre.md)), d'après les maquettes validées par Alex.

## Ce qui change pour Alex

- **Mails et Messages** : le menu des vues (boîte de réception, à traiter, projets, catégories…) est posé sur le
  fond, sans cadre blanc ; la vue où tu es se lit par une pastille claire. La liste des conversations et le fil
  ouvert sont des cartes aux coins arrondis, avec une ombre douce.
- **Contacts** : la liste des personnes est une carte en verre ; en grille, chaque personne est une tuile en verre.
- Rien ne change dans les gestes, les raccourcis, ni la largeur réglable des colonnes.

## Pas dans ce lot

La maquette des Contacts montre la liste et la fiche côte à côte : SYLAS le fait déjà dans la fiche d'une personne
(étape 04 de la V7), l'annuaire reste une liste ou une grille. La bulle « SYLAS propose » dans une conversation et
le panneau de la personne à droite d'une conversation sont des fonctions, pas du style : à valider avant de coder.

## Technique

- `src/app/globals.css` : `.mail-nav`, `.mail-list-col`, `.mail-reader`, `.table-wrap` de l'annuaire, `.person-card`.
- `src/components/messages/inbox.module.css` : la carte de la boîte des messages.
- Aucun composant modifié, aucune migration, aucune dépendance.

## Tests

- `tests/e2e/givre-communication.spec.ts` (projet `givre-communication`) : menu sans cadre, cartes arrondies,
  pas de débordement sur téléphone, accessibilité, sur les trois pages.
