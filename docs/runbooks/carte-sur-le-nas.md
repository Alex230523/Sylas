# Poser la carte hors ligne sur le NAS

Quand : à l'installation du lot 6, puis une fois par an pour rafraîchir le fond. Décision : [ADR 0030](../decisions/0030-voyages-immich-et-carte.md).

La grande carte des Voyages ne demande rien à Internet : son fond est **un seul fichier** (PMTiles, extrait du fond de carte libre de Protomaps, données OpenStreetMap), plus les polices et les icônes. Sans ces fichiers, Voyages › Carte le dit et montre les lieux en liste : rien d'autre ne casse.

Tout se fait dans le dossier `deploy/` de la machine qui héberge SYLAS — le NAS, ou le Mac (`~/Sylas/app/deploy`) : le NAS n'est pas nécessaire. **Réglages › Fond de carte** suit ces mêmes étapes et dit, fichier par fichier, ce que SYLAS trouve.

## 1. Le dossier

```bash
mkdir -p data/carte
```

Il est monté en lecture seule dans SYLAS (`/carte`, variable `SYLAS_MAP_DIR` déjà posée par `compose.yaml`). SYLAS ne sert que trois sortes de fichiers, avec ces noms exacts :

```
data/carte/
├── monde.pmtiles                       le fond de carte
├── fonts/Noto Sans Regular/0-255.pbf…  les polices des étiquettes
└── sprites/v4/dark.json, dark.png, dark@2x.json, dark@2x.png   les icônes
```

## 2. Le fond de carte

1. Ouvrir <https://maps.protomaps.com/builds> et copier le lien du fichier le plus récent (de la forme `https://build.protomaps.com/AAAAMMJJ.pmtiles`). Le fichier complet fait environ 120 Go : on n'en télécharge qu'un extrait.
2. Extraire le monde jusqu'au niveau de zoom 8 (les pays, les régions, les villes ; la carte reste lisible au-delà en agrandissant) :
   ```bash
   docker run --rm -v "$PWD/data/carte:/out" protomaps/go-pmtiles:v1.31.2 \
     extract https://build.protomaps.com/AAAAMMJJ.pmtiles /out/monde.pmtiles --maxzoom=8
   ```
   Compter environ 1 Go et quelques minutes (la taille double à chaque niveau de zoom ; `--maxzoom=9` donne environ 2 Go, pour plus de détail dans les villes).
3. Vérifier : `ls -lh data/carte/monde.pmtiles`.

Le fichier peut aussi être préparé sur le Mac (même commande, ou le programme `pmtiles` des [versions de go-pmtiles](https://github.com/protomaps/go-pmtiles/releases)) puis copié dans `data/carte/`.

## 3. Les polices et les icônes

1. Télécharger l'archive des [basemaps-assets de Protomaps](https://github.com/protomaps/basemaps-assets) (« Code › Download ZIP »).
2. Copier ses dossiers `fonts/` et `sprites/` dans `data/carte/` (seul `sprites/v4/` sert, thème `dark`).
   ```bash
   unzip basemaps-assets-main.zip -d /tmp/assets
   cp -r /tmp/assets/basemaps-assets-main/fonts /tmp/assets/basemaps-assets-main/sprites data/carte/
   rm -rf /tmp/assets basemaps-assets-main.zip
   ```

Polices sous licence SIL Open Font License, icônes sous licence MIT, données © OpenStreetMap (mention affichée sur la carte).

## 4. Vérifier

- SYLAS → **Réglages › Fond de carte** : « Prêt », avec le poids du fond, ses niveaux de zoom et « monde entier ». La page lit l'en-tête du fichier : un téléchargement interrompu sort en « À refaire » (poids trouvé sur poids attendu), un fond régional en « À revoir », une police ou une icône manquante est nommée.
- **Voyages › Carte** : le fond s'affiche en sombre, avec un pin par lieu visité (plein) ou prévu (creux), les noms en français et la mention « © OpenStreetMap · Protomaps ».
- Pas besoin de redémarrer SYLAS : les fichiers sont lus à chaque demande.

## Rafraîchir le fond (une fois par an)

Refaire l'étape 2 avec le build le plus récent, sous un autre nom, puis remplacer : `mv data/carte/monde-neuf.pmtiles data/carte/monde.pmtiles`. Le navigateur voit le changement (l'ETag suit le fichier) et recharge la carte.

## En cas de problème

| Ce qu'on voit                                  | Cause probable et remède                                                                                                    |
| ---------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| « La carte hors ligne n'est pas encore posée » | `data/carte/monde.pmtiles` absent ou mal nommé ; ou SYLAS démarré avant la création du dossier : `docker compose up -d web` |
| Le fond s'affiche sans aucun nom de lieu       | Polices absentes : `ls "data/carte/fonts/Noto Sans Regular" \| head` doit lister des fichiers `.pbf`                        |
| Des carrés vides à la place des icônes         | `data/carte/sprites/v4/dark.json` absent                                                                                    |
| La carte reste noire, erreur dans la console   | Le fichier a été tronqué (téléchargement interrompu) : Réglages › Fond de carte le dit ; refaire l'étape 2                  |
