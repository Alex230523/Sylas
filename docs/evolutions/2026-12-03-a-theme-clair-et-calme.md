# 2026-12-03 — A — Thème « clair et calme »

Décision : [ADR 0036](../decisions/0036-theme-clair-et-calme.md). Référence : [DESIGN.md](../DESIGN.md).

## Périmètre

Toute l'interface : le cockpit HUD sombre (fond noir, accent cyan, capitales à chasse fixe) devient un thème clair et sobre, choisi par Alex parmi quatre pistes montrées sur la même page d'accueil (piste A). Aucune donnée, aucune route, aucune règle métier ne change.

## Ce qui a changé

- **Jetons** (`src/app/globals.css`) : fond `#F6F7F9`, cartes blanches, texte `#111827`, gris `#5B6472`, accent bleu `#1D4ED8`, tons pâles pour l'actif, l'avertissement et le danger ; coins de 14 px (cartes) et 10 px (boutons, champs) ; ombre légère.
- **Habillage** : plus de quadrillage, de coins lumineux, de halos ni de « ◢ » devant les titres ; titres de cartes en 14 px gras ; navigation en pastilles ; alertes sur fond pâle ; orbe bleue plus petite, sans halo.
- **Typographie** : Inter partout en casse normale ; chiffres en largeur égale (`.mono`) ; JetBrains Mono réservée au code (`--font-code`).
- **Textes** : les libellés écrits en capitales (fil d'Ariane, états, compteurs) et les `toUpperCase()` d'affichage sont passés en casse normale, dans 80 fichiers de pages et de composants.
- **Divers** : couleur du thème du navigateur et du manifeste, fond de carte Protomaps en variante « light », boutons de la carte sans inversion.

## Tests

- `npm run check` (lint, Prettier, types, 321 tests unitaires).
- `npm run test:e2e` : axe repasse sur toutes les pages contrôlées avec les nouveaux contrastes ; les tests qui cherchaient un titre précédé de « ◢ » cherchent le titre seul.
- Captures d'écran refaites sur les données de démonstration.

## Reste à faire

- Version iPhone de la maquette dans ce style.
- Thème sombre facultatif (`[data-theme="dark"]`), si l'envie revient.
