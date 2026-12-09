# Deux comportements qui faisaient échouer la CI au hasard (9 décembre 2026)

## Périmètre

Deux défauts réels, vus parce que des tests de bout en bout échouaient une fois sur trois environ.

## Ce qui a changé

- **Plan 3D, place des fenêtres** (`src/components/homestead/plan/studio.tsx`) : deux flèches de suite au clavier envoyaient deux enregistrements en même temps. S'ils arrivaient dans le désordre, la base gardait l'avant-dernière place. Les envois partent maintenant un par un, et seul le dernier en attente compte (la remise en place passe par la même file). Test qui échouait : `lot-10` « les fenêtres se ferment, se déplacent au clavier… ».
- **Voyages, photos au bord des dates** (`src/components/memory/trip-forms.tsx`, page du voyage) : après « Finir le voyage le… », les photos au bord disparaissent, et la confirmation « Dates élargies » disparaissait avec elles quand le rafraîchissement arrivait vite. Le composant reste monté quand le voyage est daté, et ne montre plus que la confirmation s'il n'y a plus rien au bord. Test qui échouait : `lot-06` « Immich : branché, photos d'un voyage passé… ».

## Migrations

Aucune.

## Tests

Les deux tests existants couvrent le comportement ; ils passent plusieurs fois de suite en local.

## Reste à faire

Rien.
