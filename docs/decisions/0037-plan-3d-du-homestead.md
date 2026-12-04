# 0037 — Plan 3D du Homestead : Three.js chargé à part, le plan relié aux espaces, des réseaux estimés puis mesurés

- **Date** : 2026-12-04
- **Statut** : Acceptée
- **Lot** : 10

## Contexte

Le Homestead du lot 7 décrit le projet d'autonomie en listes : espaces, phases, budget, éléments, potager. Alex veut le **voir** : un plan 3D libre de son terrain, où il pose et déplace la maison principale (découpée en pièces, sur plusieurs niveaux), l'annexe, la bibliothèque, les pièces extérieures (cloître, cour, kiosque), le potager et ses bacs, les points d'eau et les rigoles. Un clic sur une partie ouvre des fenêtres sur les côtés : automatisations, consommation et production, gestes possibles, entretien, étapes, budget, plantes.

Choix d'Alex au cadrage (maquettes du 3 décembre) :

- vraie 3D libre (tourner, zoomer), style « méditerranéen doux » du guide de sa page Notion « Projet Homestead » ;
- fenêtres flottantes : toutes s'ouvrent, et leur place est retenue ;
- un terrain rectangulaire d'abord, puis les vrais contours d'un terrain repéré ; un relief modelable, avec un avertissement quand une rigole remonte ;
- plusieurs niveaux par bâtiment, faciles à ajouter (étage, sous-sol) ;
- des vues par réseau (eau, électricité, chaleur, déchets) avec, à gauche, le bilan global puis le détail pièce par pièce ;
- l'entretien (piscine, citerne…) déclenché au calendrier **et** par capteur ;
- le chauffage n'est pas choisi : comparer des scénarios ;
- les consommations : estimées tant que rien n'est construit, puis mesurées par Home Assistant ;
- iPhone : consultation seulement.

## Décision

- **Three.js 0.187.0** (licence MIT) dessine la scène, avec `OrbitControls` pour tourner et zoomer. Le module de la scène (`src/components/homestead/plan/scene.ts`) est **impératif** et **chargé par un import dynamique** depuis la seule page `/homestead/plan` : le reste de SYLAS n'embarque pas Three.js. Il dessine ce qu'on lui donne et remonte les clics ; tout l'état (vue, moment, sélection, outils, fenêtres) vit dans le composant React `studio.tsx`. Aucun `eval`, rien à changer à la politique de sécurité du contenu. Sans WebGL, la page le dit et la liste des parties reste utilisable.
- **Le plan est dans PostgreSQL**, en mètres (x vers l'est, y vers le sud, z vers le haut) : un terrain (`homestead_plan`, une ligne : dimensions, contours, position, nord, relief en centimètres tous les 2 m, besoin de chaleur), des parties (`homestead_parts` : 23 sortes, dimensions, rotation, toit, matière, arcades, zone de Home Assistant), les niveaux des bâtiments (`homestead_levels`), les lignes des réseaux (`homestead_lines`), les flux estimés (`homestead_flows`), l'entretien (`homestead_maintenance`), les options de chauffage (`homestead_heat_options`) et la place des fenêtres (`homestead_windows`).
- **Une partie se planifie par l'espace du lot 7** qui lui est relié : état, phase, priorité, budget, dépenses d'Actual, éléments et étapes restent dans l'espace, **rien n'est recopié**. Poser une partie « à planifier » (bâtiment, cloître, piscine…) crée son espace ; une haie ou une allée n'en a pas. Les étapes types (recherche, plan, devis, urbanisme, réalisation, finitions) sont des tâches reliées à l'espace. **Retirer une partie l'archive** (et ses pièces) sans toucher à son espace ; elle se remet d'un clic.
- **Les pièces suivent leur bâtiment** : une pièce est une partie avec un parent et un niveau ; déplacer le bâtiment déplace ses pièces ; la hauteur d'un bâtiment se calcule depuis ses niveaux. On n'enlève un niveau que s'il est vide et au bord (dernier étage, sous-sol le plus profond).
- **Les réseaux sont des estimations par jour** (L, kWh, kWh de chaleur, kg), posées partie par partie (consomme, produit, stocke), éventuellement reliées à un capteur de Home Assistant dont la valeur s'affiche à côté. Les bilans et le détail pièce par pièce sont des fonctions pures (`plan-calc.ts`) calculées dans le navigateur. Pour l'extérieur (lampadaires, pompe de la piscine), même chose : une estimation d'abord, puis un sous-compteur par circuit ou un appareil qui mesure lui-même, relié par son capteur.
- **Le relief** est une grille modelée au pinceau (monter, creuser, aplanir, adoucir) et enregistrée d'un coup ; la pente de chaque rigole se calcule dessus, et un tronçon qui remonte de plus de 2 cm est signalé.
- **Le soleil** se calcule sur place (algorithme simplifié de la NOAA) pour le jour repère d'une saison et l'heure choisie, à la position du terrain, ou à Bruxelles tant qu'elle n'est pas posée.
- **Le chauffage se compare sur dix ans** : installation, plus l'énergie achetée (besoin ÷ rendement, moins la part gratuite comme le bois du terrain, fois le prix). Le besoin vient d'Alex, ou d'une estimation (60 kWh par m² chauffé et par an, maison bien isolée), dite comme telle.
- **L'entretien est une règle par partie** : au calendrier (tous les N jours, certains mois) ou sur un capteur (minimum, maximum). Il crée une tâche, prévient Alex, ou lance **un geste de Home Assistant vérifié comme un clic d'Alex** (`checkServiceCall` à l'écriture, `runHomeService` à l'exécution : jamais serrure, alarme ni porte motorisée). La règle « Entretien du Homestead » passe chaque matin et à chaque relecture de Home Assistant ; une règle sur capteur n'agit qu'au **passage** hors limites, et une valeur illisible ne conclut rien. Les notifications ne disent jamais la mesure.
- **Les fenêtres flottantes** se déplacent à la souris, au doigt ou au clavier (flèches sur la poignée) ; leur place et leur fermeture sont retenues par partie, sans événement (ce n'est pas une donnée). Sur téléphone, elles s'empilent sous la vue et le mode édition est masqué.
- Les événements `homestead.plan_changed`, `part_changed`, `line_changed`, `flow_changed`, `maintenance_changed`, `maintenance_due`, `heat_option_changed` disent la sorte de la partie ou le réseau, jamais un nom, une mesure ou un montant. Retirer une partie et supprimer une règle d'entretien sont audités. Rien du plan n'est envoyé à Claude.

## Conséquences

- Une nouvelle dépendance : un morceau de 610 Ko (150 Ko compressé) dans la construction, téléchargé seulement par la page du plan, après son affichage.
- La page a besoin de WebGL ; dans un navigateur sans écran (tests), SwiftShader le fournit, comme pour la carte du lot 6.
- Le plan est une maquette, pas un dessin d'architecte : volumes simplifiés, cotes au demi-mètre, toits génériques. Les plans d'exécution restent l'affaire de l'architecte.
- Le réel par pièce dépend des capteurs que Home Assistant connaît : sans sous-compteur, une pièce reste estimée, et l'écran le dit.

## Alternatives écartées

- **Une vue 2D seulement** (plan d'architecte en SVG) : plus simple, mais Alex a demandé une vraie 3D libre.
- **React Three Fiber** : une couche de plus sur Three.js et une seconde dépendance, pour une scène qu'un module impératif de quelques centaines de lignes dessine.
- **Babylon.js** : plus lourd, et rien dont le plan ait besoin en plus.
- **Un logiciel de plan à part (Sweet Home 3D, SketchUp)** : pas relié aux espaces, au budget, à Home Assistant ni aux tâches.
- **Recopier l'état et le budget dans la partie** : deux vérités qui finissent par diverger ; l'espace du lot 7 reste la seule.
- **Le relief en maillage libre** : une grille de 2 m suffit pour des pentes, des buttes et des terrasses, et se valide simplement.
