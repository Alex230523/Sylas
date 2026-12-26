# Atlas — choisir la couverture d'un lieu (26/12/2026)

Suite de [la couverture d'un lieu](2026-12-26-c-atlas-couverture-d-un-lieu.md). Branche `claude/atlas-couverture-lieu-choisie`.

## Ce qui change

- **Fiche d'un lieu**, sous la couverture : « Choisir la couverture » ouvre les photos prises ici (24 au plus : favorites d'abord, puis les plus récentes). Un clic sur une photo en fait la couverture ; la légende dit alors « tu l'as choisie ».
- « Revenir au choix automatique » rend la main à SYLAS (une favorite, sinon la plus récente).

## Règles

- **On ne choisit qu'une photo prise ici** : même règle que la couverture automatique (à 10 km au plus ; sans position, même ville d'après Immich dans le même pays). Une photo prise ailleurs, une vidéo, une photo d'un voyage retiré sont refusées.
- **Seul l'identifiant de la photo est gardé** (`places.cover_asset_id`). Aucune photo n'est copiée ; rien n'est lu ni écrit dans Immich.
- **Un choix qui n'est plus une photo prise ici est ignoré**, sans erreur : le lieu a été déplacé, la photo n'est plus rattachée à un voyage, le voyage a été retiré. Le choix automatique reprend ; si la photo redevient « prise ici », le choix reprend.
- La couverture en cours est toujours dans les photos proposées.
- Un pays ou une région n'ont toujours pas de couverture.
- **Événement** `item.updated` avec `fields: ["cover"]`, comme pour la couverture d'un voyage : il dit que la couverture a changé, pas laquelle.
- **Couche d'actions** : `travel.place.cover.set`, faite seule par une IA (comme `travel.cover.set` ; elle se défait d'un geste).

## Comment

- Migration `202612261841_lieu_couverture_choisie.sql` : colonne `places.cover_asset_id`. **À appliquer par Alex au déploiement.**
- `src/domains/travel/place-photos.ts` : `rankPlacePhotos`, `pickPlaceCover(photos, choix)`, `setPlaceCover` ; `placePhotos` rend aussi `chosen` et `gallery`.
- Route `PUT /api/voyages/lieux/[id]/couverture`. Aucune dépendance nouvelle.

## Ce que ce lot ne fait pas

- Voir plus de 24 photos, ou toutes les photos du lieu en galerie.
- La couverture dans les listes, sur la carte, dans l'export.
- À la fusion de deux fiches, le choix de la fiche absorbée n'est pas repris.
