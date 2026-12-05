# 0040 — Objets dans les meubles, catégories à deux niveaux, déménagement carton par carton

- **Date** : 2026-12-05
- **Statut** : Acceptée
- **Lot** : 12B (seconde partie du lot 12, après [l'ADR 0039](0039-bibliotheque-3d.md))

## Contexte

Le lot 12 a donné à chaque livre sa place dans un meuble, chez moi et au Homestead. Au cadrage, Alex a aussi choisi :

- **les objets rangés comme les livres** : une pendule sur une commode, un vase dans une bibliothèque ;
- **des catégories à deux niveaux**, modifiables (Antiquité › Horlogerie, Art › Peinture, Utilitaire › Cuisine) ;
- **un plan de déménagement** carton par carton.

Au lot 8, un objet a une catégorie dans une liste fermée de 14 codes, et une pièce en texte libre. Un meuble du plan 3D (lot 12) n'est qu'une bibliothèque, alors qu'une commode Louis XV est aussi un objet de valeur de l'inventaire.

## Décision

- **Catégories en table** (`object_categories`) : deux niveaux au plus, garantis par un déclencheur. Un nom est unique sous un même parent, sans tenir compte de la casse.
  - Les 14 catégories du lot 8 deviennent les premières lignes ; elles gardent leur code. « Antiquité » et « Utilitaire » s'ajoutent, avec des sous-catégories de départ.
  - Un objet garde dans `category` le code de sa catégorie de premier niveau : les filtres, les événements, l'import de Notion et la wishlist continuent de parler en codes. Une catégorie créée par Alex donne le code « autre ».
  - Retirer une catégorie ne perd aucun objet : ceux d'une sous-catégorie remontent dans sa catégorie, ceux d'une catégorie vont dans « Autre ». « Autre » ne se retire pas.
  - Le filtre par catégorie prend aussi ses sous-catégories.
- **Un objet se range comme un livre** : la table `placements` du lot 12 vise déjà un élément, rien n'y change.
  - Sa **largeur** occupe l'étagère comme l'épaisseur d'un livre. Sans mesures, on suppose 15 cm de large et 20 cm de haut, et l'écran dit « estimé ».
  - Un objet a désormais largeur, hauteur, profondeur (cm) et une case **fragile**.
  - **Le pré-tri ne déplace jamais un objet**, même quand Alex « reprend tout » : les objets posés sont comptés comme place prise (`fixed`), les livres se posent après eux, et les rangs restent sans trou.
  - Le pré-tri ne range des livres que dans les **bibliothèques** : un livre posé sur une table ou dans une commode y reste.
- **Un meuble a une forme** (`furniture_style`) : bibliothèque, commode (fermée, tiroirs), table, siège, lit, autre.
  - Une table, un siège, un lit n'ont qu'**un dessus** : une seule « étagère », toute la surface, 60 cm libres au-dessus, que redimensionner ne remet pas à zéro. Ils ne se redécoupent pas.
  - Une commode se découpe en deux ou trois étagères intérieures.
  - Changer la forme reprend la découpe proposée pour la nouvelle forme ; les cases qui disparaissent rendent leur contenu « à ranger ».
  - La 3D dessine chaque forme : tiroirs d'une commode, pieds d'une table, dossier d'un siège, tête d'un lit, et ce qui est posé sur un dessus.
- **Un meuble peut être un objet de l'inventaire** (`object_id`) : la commode du plan est la commode de l'inventaire, avec sa valeur, sa photo et sa facture. Rien n'est recopié.
  - **Une fois par maison** (`UNIQUE (object_id, site)`) : la commode d'aujourd'hui et sa place prévue au Homestead sont le même objet. C'est ce qui permet au déménagement de dire « la commode va du salon à la salle de lecture ».
  - Un objet devenu meuble quitte les étagères où il était posé, et ne peut plus y être posé.
- **Plan de déménagement** (`movingPlan`, fonction pure ; `movingPlanView` le remplit). Rien n'est écrit.
  - Un carton ne mélange **jamais deux destinations** : on le déballe devant le bon meuble.
  - Dans un carton, l'ordre est celui de l'**arrivée** (étagère, puis rang).
  - Un carton reçoit environ **70 cm de dos** (un carton « livres » de 40 × 30 × 30 cm, livres à plat).
  - Un objet **fragile** part seul, dans un carton marqué « Fragile » (écrit, pas seulement coloré).
  - Un objet de **plus de 50 cm** de côté voyage tel quel.
  - Les meubles qui sont des objets sont listés à part (d'où, vers où).
  - Ce qui est rangé chez moi sans place prévue au Homestead est listé : à ranger, vendre ou donner.
  - La page s'imprime : une étiquette par carton, deux par ligne.
- **Événements** : `inventory.categories_changed` dit une action et un niveau, jamais un nom de catégorie. Les placements d'objets réutilisent `inventory.placement_changed` (sans titre).

## Conséquences

- Rien de nouveau ne part chez un tiers : ni Claude, ni Open Library ne voient les objets, leurs catégories ou le déménagement.
- La photo d'un objet apparaît sur sa face, dans la vue 3D d'un meuble ; elle est servie par la même route qu'au lot 8, derrière la session.
- Inventaire › Objets gagne le filtre par catégorie et la gestion des catégories ; Inventaire gagne l'onglet « Déménagement ».

## Alternatives écartées

- **Garder la liste fermée de codes et ajouter un champ « sous-catégorie » libre** : pas de renommage, pas d'ordre, des fautes de frappe qui font deux catégories.
- **Des catégories à profondeur libre** : Alex a choisi deux niveaux ; plus, c'est un arbre qu'on ne lit plus dans un menu.
- **Un meuble recopié dans l'inventaire** (ou l'inverse) : deux fiches à tenir d'accord. Le lien suffit.
- **Un lien unique objet → meuble** : il aurait fallu deux objets pour la commode d'aujourd'hui et celle de demain, et le déménagement n'aurait pas pu les relier.
- **Calculer les cartons au volume** : les mesures des livres sont estimées ; le dos cumulé est ce qu'Alex vérifie en remplissant un carton.
- **Laisser le pré-tri déplacer les objets** : un objet est posé à un endroit choisi (la pendule au milieu de la cheminée), pas par genre.
