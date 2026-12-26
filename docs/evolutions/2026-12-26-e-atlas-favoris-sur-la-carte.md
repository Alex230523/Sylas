# Atlas — les favoris se voient sur la carte (26/12/2026)

Suite de [favoris et souhaits, suite](2026-12-26-a-atlas-favoris-souhaits-suite.md). Branche `claude/atlas-favoris-sur-la-carte`.

## Ce qui change

- **Voyages › Carte** : un lieu favori porte un **anneau** autour de son repère, sur les deux rendus (un bouton par lieu, et la couche groupée).
- La légende le dit dès qu'un favori est sur la carte ; la bulle d'un lieu ajoute « favori » ; le nom lu d'un repère aussi (« Lisbonne, favori »).

## Règles

- **L'anneau s'ajoute au statut, il ne le remplace pas** : un favori visité reste bleu, un favori souhaité reste creux. Le filtre « Favoris seulement » ne change pas.
- **Une forme, pas une couleur seule** : l'anneau est un second cercle. Sa couleur est l'ambre du design system (`--warn`), la même en clair et en sombre que partout ailleurs.
- Dans un groupe de lieux, l'anneau n'apparaît qu'une fois le groupe ouvert : le groupe ne dit pas s'il contient un favori.

## Comment

- `src/components/travel/atlas-map.tsx` : couche `favorites` sous les points. `src/components/memory/world-map.tsx` : `data-favorite` sur le bouton. Styles dans `src/app/globals.css`.
- Pas de migration, d'action, de route ni de dépendance. Rien ne change dans le cœur.

## Ce que ce lot ne fait pas

- **La couleur de l'anneau ne se règle pas** (les couleurs des statuts, si). Le prompt demandait « favori doré » : c'est l'ambre du design system, pas un doré à part.
- L'anneau sur la carte en image (SVG, PNG), sur la relecture de la Chronologie et sur la carte du Réseau.
- Un signe sur un groupe qui contient un favori.
