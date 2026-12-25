# Atlas — couleurs de la carte réglables (25/12/2026)

Suite de l'atlas ([lots 1 à 9](2026-12-24-e-atlas-pin-traveler.md), [lot 10](2026-12-24-i-atlas-fond-de-carte.md)). Branche `claude/atlas-couleurs-carte`.

## Ce qui change

- **Voyages › Carte, panneau « Couleurs de la carte »** : une couleur par statut de lieu (visité, visité sans date, prévu, à confirmer, souhait). « Couleurs d'origine » remet tout.
- **Une palette fermée de huit couleurs** (bleu, azur, violet, gris, vert, ambre, rose, rouge), pas un code libre : chaque nom renvoie à un jeton du design system, qui a sa valeur en thème clair et en thème sombre. SYLAS ne garde que le nom.
- **Deux statuts ne peuvent pas avoir la même couleur** : sur la carte groupée, deux ronds pleins de même couleur ne se distingueraient plus. Le formulaire le dit avant l'envoi, le serveur le refuse aussi.
- **La couleur ne porte jamais seule le statut** : la forme du repère (plein ou creux), son libellé et la légende ne changent pas.
- Le réglage vaut pour la carte (les deux rendus : un bouton par lieu, et la couche groupée), sa légende, et la relecture de Voyages › Chronologie. La carte du réseau garde ses couleurs : ses statuts (résidence, rencontre, voyage commun) ne sont pas ceux des lieux.

## Un changement visible sans rien régler

Les deux rendus de la carte n'avaient pas tout à fait les mêmes couleurs d'origine. Ils sont alignés sur celles de la légende : sur la carte « un bouton par lieu », un lieu prévu passe du bleu au violet, un lieu visité sans date du bleu à l'azur, un lieu à confirmer d'un gris à un autre ; sur la couche groupée, un souhait passe de l'orange à l'ambre (l'orange n'atteignait pas un contraste de 3:1 sur le fond clair).

## Comment

- `src/domains/travel/map-palette.ts` (pur, lu aussi par le navigateur) : palette, jetons, couleurs d'origine, validation, relecture prudente de la base. `map-colors.ts` : lecture et écriture en base.
- Migration `202612250947_carte_couleurs.sql` : table `travel_map_settings` (une ligne, les noms de couleurs). Additive.
- Action `travel.map.colors` (interdite aux agents et aux jetons), route `PUT /api/voyages/carte/couleurs`, événement `travel.map_colors_changed` (sans contenu).
- La page pose des propriétés CSS (`--atlas-visited: var(--success)`…) ; les repères, la légende et la couche de la carte les lisent, avec la couleur d'origine en repli.

## Tests

- Unitaires `tests/unit/atlas-map-colors.test.ts` (6) : palette cohérente ; **chaque couleur a un contraste d'au moins 3:1 sur le fond de la page et sur celui des panneaux, en clair et en sombre** (valeurs lues dans `globals.css`) ; couleurs d'origine distinctes ; valeur inconnue en base ; style fait de jetons seulement ; validation.
- Intégration `tests/integration/atlas-couleurs.integration.ts` (6) : sans réglage, choix gardé et événement, refus (doublon, hors palette, vide), valeur abîmée en base, remise d'origine, agent et jeton refusés.
- Bout en bout : réglage, doublon refusé, rechargement, chronologie, refus du serveur, remise d'origine, axe (`atlas-import`) ; avec un fond de carte, la couleur choisie arrive jusqu'à la couche de la carte (`atlas-carte`).

## Limites

- Les listes sous la carte n'ont pas de pastille de couleur : le réglage ne s'y voit pas.
- La fiche d'un lieu et la carte du réseau ne suivent pas ce réglage.
