# 0039 — Bibliothèque en 3D : deux maisons, des meubles à vraies mesures, une place par livre

- **Date** : 2026-12-05
- **Statut** : Acceptée
- **Lot** : 12 (première partie : les livres ; les objets, les catégories et le déménagement suivent au lot 12B)

## Contexte

Au lot 8, un livre a une « étagère » en texte libre, et un objet une pièce en texte libre. Le plan 3D du lot 10 dessine le Homestead, pas le logement d'aujourd'hui. Alex veut que chaque livre ait sa place dans un meuble, pour pré-trier sa bibliothèque et en avoir une image en 3D, aujourd'hui et au Homestead.

Choix d'Alex au cadrage :

- **les deux maisons** : une place aujourd'hui et une place prévue au Homestead ;
- **meuble › étagère › rang** : la place exacte ;
- **des dos réalistes** : couleur de la couverture, épaisseur d'après les pages, hauteur d'après la reliure ;
- **pré-tri par genre** ; genre lu dans Open Library, **Claude si c'est flou**, validé par Alex ;
- **meubles en centimètres**, avec une alerte quand une étagère déborde ;
- **le logement d'aujourd'hui dessiné avec le même outil** (un second plan 3D) ;
- trois façons de ranger : **scanner une étagère** dans l'ordre, **glisser en 3D**, **SYLAS propose, Alex valide**.

## Décision

- **Une seule table de parties, deux maisons.** `homestead_parts` gagne `site` (`homestead` ou `home`). « Chez moi » a sa propre emprise (`home_plan`, un rectangle) et réutilise l'atelier du lot 10 : bâtiments, niveaux, pièces, Home Assistant. Il n'a ni relief, ni réseaux, ni entretien, ni chauffage, ni planification (aucun espace du lot 7 : une contrainte l'interdit). Les réseaux refusent une partie de « Chez moi ». Les requêtes du Homestead filtrent `site = 'homestead'`.
- **Un meuble est une partie** (`furniture`) posée dans une pièce, une pièce extérieure, un kiosque ou une « autre » partie de la même maison. Il suit sa pièce quand elle bouge ou change de niveau, et il est retiré avec elle.
- **Ses étagères ont de vraies mesures** (`furniture_shelves`). Le meuble est découpé en cases égales, colonnes × étagères, planches de 2 cm déduites. Redécouper garde les cases qui restent, avec leurs livres et leur genre. Une case qui disparaît rend ses livres « à ranger », et la réponse dit combien. Redimensionner le meuble garde la découpe.
- **Un placement par livre et par maison** (`placements` : étagère et rang de gauche à droite, sans trou). Poser, insérer à un rang, déplacer et retirer resserrent les voisins. Un verrou par maison évite que deux gestes simultanés se marchent dessus. Un meuble retiré garde ses placements, retrouvés si on le remet. La table vise un élément (`items`) : les objets s'y rangeront au lot 12B.
- **Seuls les livres papier possédés se rangent** : ni envie, ni numérique, ni audio.
- **Mesures d'un livre** : reliure (poche 18 cm, broché 22 cm, relié 24 cm, grand format et album 30 cm) ; épaisseur d'après les pages (0,12 mm par feuille plus la couverture, 25 mm si on ne sait pas). Les mesures saisies par Alex l'emportent.
- **Couleur du dos** : le serveur ne décode pas d'images (pas de nouvelle dépendance). C'est le navigateur qui réduit la couverture, servie par SYLAS, à un pixel, puis renvoie la couleur une fois (`spine_color`). Une couverture changée efface la couleur. Sans couverture, une teinte calme est tirée du titre.
- **Genre** (21 genres, liste fermée) : la règle « Genre des livres » lit d'abord les sujets d'Open Library (demandés par l'ISBN seul, gardés avec la fiche). Si un genre ressort clairement, c'est la proposition. Sinon, **Claude Haiku, sans outil**, reçoit **le titre et les auteurs seulement**, entre balises `<livre>` (donnée non fiable), et choisit dans la liste. Rien n'est posé sans Alex : il valide un par un ou tout d'un coup, et un genre choisi à la main n'est jamais remplacé.
- **Pré-tri** (`proposeShelving`, fonction pure) :
  - chaque genre va d'abord sur les étagères qui portent ce genre ;
  - un genre sans étagère, ou qui déborde, prend l'étagère libre suivante, qui reçoit son nom, le plus gros genre d'abord ;
  - dans un genre, l'ordre suit le nom de l'auteur, puis le titre ;
  - un livre trop haut passe à l'étagère suivante ; sans place, il reste « à ranger » avec sa raison ;
  - Alex voit l'aperçu, puis applique. L'application recalcule sur les mêmes règles, en gardant ou non ce qui est déjà rangé.
- **Scanner une étagère** : chaque ISBN scanné se pose au bout de l'étagère choisie. Un livre inconnu est d'abord ajouté depuis Open Library, comme au lot 8.
- **Vue 3D d'un meuble** (`shelf-scene.ts`, Three.js chargé à part) : planches, et dos des livres avec leur titre écrit dessus. Un clic choisit un livre, un glisser le déplace. La même chose existe en liste, au clavier et au lecteur d'écran (déplacer vers une étagère et un rang, retirer). Dans le plan 3D, la face avant d'un meuble montre ses étagères et la couleur des dos.
- **Événements** : `inventory.shelves_changed`, `inventory.placement_changed`, `inventory.genre_proposed` et `inventory.genre_set` disent une sorte, une maison et un nombre, jamais un titre, un genre de livre ou un nom de meuble. `homestead.part_changed` gagne la maison.

## Conséquences

- Ce qui part chez Claude change : jusqu'ici, rien de l'inventaire n'y allait (ADR 0034). Désormais, le titre et les auteurs d'un livre au genre flou y partent ; ni l'état de lecture, ni la note, ni l'emplacement, ni les objets. C'est écrit dans SECURITE.md et dans le centre d'automatisations.
- Open Library reçoit aussi, une fois par livre, l'ISBN d'un livre déjà dans la bibliothèque (pour ses sujets).
- Le plan 3D de « Chez moi » vit sous Maison › Plan 3D ; la bibliothèque sous Inventaire › Bibliothèque.
- Le champ « étagère » du lot 8 reste (repère libre, et import de Notion), mais ce n'est plus lui qui dit où est un livre.

## Alternatives écartées

- **Une table séparée pour « Chez moi »** : tout l'atelier du lot 10 (niveaux, pièces, fenêtres, déplacement) aurait été dupliqué.
- **Des positions en centimètres sur l'étagère** : le rang suffit, il ne se dérègle pas quand l'épaisseur estimée d'un livre change, et c'est ce qu'Alex lit sur le meuble.
- **Décoder les couvertures sur le serveur** (sharp, une bibliothèque d'images) : nouvelle dépendance pour une couleur ; le navigateur sait le faire.
- **Ranger automatiquement sans validation** : Alex a choisi de valider ; l'aperçu ne coûte qu'un clic.
- **Demander le genre à Claude pour tous les livres** : Open Library suffit souvent, et n'envoie que l'ISBN.
