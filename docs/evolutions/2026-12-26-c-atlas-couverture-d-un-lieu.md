# Atlas — la couverture d'un lieu : une photo prise sur place (26/12/2026)

Suite de [la fiche d'un lieu](2026-12-25-f-atlas-fiche-lieu.md). Branche `claude/atlas-couverture-lieu`.

## Ce qui change

- **Fiche d'un lieu** : sous le titre, une photo prise sur place, avec en légende le nombre de photos prises ici, les voyages d'où elles viennent (liens vers leurs photos) et le jour de celle qui est montrée.
- Si des photos existent mais qu'Immich n'est pas branché, la fiche le dit et mène au réglage, sans image.

## Règles

- **« Prise ici »** : à 10 km au plus de la position du lieu. Pour un lieu sans position : la même ville, d'après Immich, dans le même pays (à l'accent et à la casse près). La légende dit laquelle des deux règles a servi.
- **Un pays ou une région n'ont pas de couverture** : leur position est un point au milieu d'un territoire.
- **Le choix** : une photo favorite d'abord, puis la plus récente, puis la plus proche. Il n'est pas gardé : il se refait à chaque ouverture, et suit donc les favorites d'Immich.
- Vidéos et voyages retirés : laissés de côté.
- **Rien n'est lu d'Immich pour chercher, rien n'est écrit, aucune photo n'est copiée.** On relit les photos déjà rattachées aux voyages ; l'image passe par la route privée des photos de voyage.
- Seules les photos rattachées à un voyage comptent : une photo prise sur place hors de tout voyage n'apparaît pas.

## Comment

- `src/domains/travel/place-photos.ts` : `placePhotos` (lecture) et `pickPlaceCover` (pur).
- Pas de migration, d'action, de route ni de dépendance.

## Ce que ce lot ne fait pas

- Choisir la couverture d'un lieu à la main ; une galerie des photos du lieu.
- La couverture dans les listes, sur la carte, dans l'export.
- Un rayon réglable, ou adapté à la taille du lieu.
