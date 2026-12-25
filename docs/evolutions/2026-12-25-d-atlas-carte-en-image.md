# Atlas — la carte en image (25/12/2026)

Suite de l'atlas ([lots 1 à 9](2026-12-24-e-atlas-pin-traveler.md)). Branche `claude/atlas-exports-image`.

## Ce qui change

- **Voyages › Sources et imports › « La carte en image »** : la carte dans un fichier qui s'ouvre partout. Les pays visités sont colorés (visite datée, ou confirmée sans date), chaque lieu est un point (plein s'il est visité, creux sinon), les étapes d'un voyage passé sont reliées en pointillés. Titre, nombre de pays, légende avec les comptes.
- **Deux formats** : SVG (un lien : il s'agrandit sans perte et s'imprime) et PNG (un bouton : le navigateur le fabrique à partir du même SVG, en 3200 × 1760). Pour un PDF : ouvrir le SVG, puis « Imprimer › Enregistrer en PDF ».
- **Deux cadrages** : le monde entier, ou resserrée sur les lieux (jamais moins de 40° de large).
- **Une année** : depuis Voyages › Mon année, la carte des lieux et des voyages de l'année affichée.
- **Complète ou expurgée** : l'expurgée ne garde que les lieux visités et arrondit les positions au centième de degré, comme les autres exports.
- Les couleurs sont celles qu'Alex a réglées sur la carte.

## Ce que l'image ne contient jamais

Aucun nom de lieu, de voyage ou de personne, aucune note : des contours, des points et des comptes. Le fichier est autonome — ni police, ni image, ni adresse extérieure, ni script — et il est servi avec une politique de sécurité qui interdit tout chargement. Le journal d'audit note le format et des comptes.

## Les contours des pays

`src/domains/travel/world-110m.json` (114 Ko) : 175 pays, en tracés au dixième de degré. Source : Natural Earth 1:110 000 000, **domaine public**, redistribué par le paquet `world-atlas`. Le fichier est refait par `scripts/build-world-outlines.mjs`, dont les sources ne sont **pas** des dépendances de SYLAS : aucune dépendance n'est ajoutée, rien n'est téléchargé à l'usage.

Conséquences de cette échelle : les très petits pays (Malte, Monaco, Singapour, les îles) n'ont pas de contour — leurs lieux restent dessinés ; une carte très resserrée montre des côtes simplifiées. Chypre du Nord et le Somaliland, sans code ISO, ne sont pas repris ; le Kosovo l'est.

**Frontières** : ce sont celles de Natural Earth, qui dessine la situation de fait. Un territoire disputé peut donc apparaître rattaché à un pays — par exemple, le contour du Maroc y recouvre le Sahara occidental, qui se colore avec lui. SYLAS ne prend pas position : c'est un choix de la source, dit sur la page.

## La vidéo du bilan de l'année

- **Voyages › Mon année › « Enregistrer la vidéo »** : le navigateur dessine les diapositives sur un canevas et l'enregistre lui-même. Rien n'est envoyé, aucun service ne fabrique la vidéo.
- **Contenu** : en couverture, la carte de l'année ; puis une diapositive par séquence du bilan, dans l'ordre choisi, avec les mêmes phrases (quatre lignes et six éléments au plus par diapositive, le reste compté). La version de partage du bilan donne une vidéo sans budget ni nom de contact.
- **Format** : 1280 × 720, trois secondes et demie par diapositive avec un fondu, sans son. MP4 quand le navigateur sait l'enregistrer, sinon WebM.
- **L'enregistrement dure le temps de la vidéo**, et l'onglet doit rester affiché (un onglet caché est ralenti par le navigateur). « Arrêter » abandonne sans garder de fichier.
- Code : `src/domains/travel/review-video.ts` (pur : diapositives, déroulé, format, mise en lignes) et `src/components/travel/review-video.tsx`.

## Comment

- `src/domains/travel/map-svg.ts` (pur) : le dessin. `export.ts` : le format `svg`, l'année, le cadrage. Route `GET /api/voyages/export?format=svg&cadrage=monde|lieux&annee=AAAA&partage=1`.
- `src/components/travel/map-image.tsx` : le lien SVG et le bouton PNG (dessin sur un canevas, dans le navigateur).
- Pas de migration.

## Tests

- Unitaires `tests/unit/atlas-map-svg.test.ts` (12) : contours (175 codes connus, aucun tracé en travers de la carte) ; couleurs du fichier égales aux jetons du thème clair ; fichier autonome, sans nom de lieu ni de voyage ; pays colorés, points pleins ou creux, liaison du seul voyage passé ; couleurs réglées ; année ; version expurgée (positions arrondies) ; signes spéciaux ; cadrage.
- Intégration (dans `pin-traveler.integration.ts`) : la carte lue en base avec les couleurs réglées, année et cadrage invalides refusés, audit sans lieu.
- Bout en bout : le SVG et ses en-têtes, le bouton PNG (fichier téléchargé, signature et dimensions vérifiées), axe.
- Vidéo — unitaires `tests/unit/atlas-review-video.test.ts` (7) : diapositives, bornes, déroulé et fondus, format, mise en lignes. Bout en bout : enregistrement arrêté (aucun fichier), puis mené au bout (fichier téléchargé, en-tête vidéo vérifié).

## Limites

- Projection plate : les hautes latitudes sont étirées, et une carte resserrée garde cette déformation.
- La légende est espacée d'après la longueur des libellés, sans mesure réelle du texte : un navigateur à police très large pourrait les resserrer.
- La vidéo n'a ni son, ni photo : la **photo de couverture** n'est pas faite (elle demande les photos d'Immich). Vue ici seulement dans Chrome sans écran, où elle sort en MP4 ; jamais essayée dans Safari ni sur iPhone.
