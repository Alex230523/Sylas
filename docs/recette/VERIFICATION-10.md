# Recette du lot 10 — Plan 3D du Homestead

## 1. Vérifié automatiquement (4 décembre 2026)

Sur la machine de développement (Node.js 22.23, PostgreSQL 18.6 embarqué, Chrome for Testing avec WebGL logiciel), branche `lot-10-homestead-3d` :

| Contrôle                                  | Commande                                              | Résultat                                                                                                                                                                                                                                                                                                                                                                                                 |
| ----------------------------------------- | ----------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Lint, mise en forme, types                | `npm run check`                                       | Aucune erreur                                                                                                                                                                                                                                                                                                                                                                                            |
| Tests unitaires                           | `npm test`                                            | 32 fichiers, 345 tests réussis (24 pour le plan : catalogue, emprise tournée, terrain à contours, relief et pinceau, rigole qui remonte, niveaux, soleil, bilans, détail pièce par pièce, chauffages, surface chauffée, moments du projet, place des fenêtres, échéances, mesure illisible, libellés)                                                                                                    |
| Tests d'intégration (PostgreSQL 18)       | `npm run test:integration`                            | 33 fichiers, 351 tests réussis (17 nouveaux : `homestead-plan.integration.ts`). Corrigé au passage : `journal-habitudes.integration.ts` posait une séance « aujourd'hui à 7 h » et échouait quand la suite tournait entre minuit et 6 h (y compris en CI) ; la séance est maintenant à 0 h 30                                                                                                            |
| Construction de production                | `npm run build` (dans `npm run test:e2e`)             | Réussie ; une page (`/homestead/plan`) et 18 routes API ajoutées ; Three.js dans un morceau à part de 610 Ko (150 Ko compressé), chargé par la seule page du plan                                                                                                                                                                                                                                        |
| Parcours de bout en bout + axe            | `npm run test:e2e`                                    | 62 tests réussis (6 nouveaux parcours du lot 10, WebGL logiciel) ; aucune violation WCAG 2.2 AA sur le plan (vue, fenêtres, édition, vues réseau, téléphone). Relevé et corrigé : le bouton « OK » d'un niveau avait un nom qui ne contenait pas son texte ; le bandeau des fenêtres passait sous une fenêtre et ne se cliquait plus ; les fenêtres par défaut débordaient de la vue                     |
| Données de démonstration                  | `npm run demo:seed` ×2                                | Un plan de démonstration : maison sur trois niveaux et sept pièces, annexe, bibliothèque, cloître et fontaine, kiosque, trois bacs, serre, verger, cyprès et olivier, citerne, piscine naturelle, phyto-épuration, panneaux, batterie, compost (30 parties), 20 estimations, 9 lignes dont 2 rigoles sur un terrain en pente, 3 conditions d'entretien, 3 chauffages ; la seconde exécution ne crée rien |
| Écrans                                    | Captures grand écran et iPhone (`SYLAS_E2E_CAPTURES`) | Plan, piscine choisie (fenêtres), maison « sans toits » et ses niveaux, vues Électricité, Eau, Chaleur, édition ; sur iPhone, la vue puis les fenêtres empilées et une liste réduite au nom et à l'état                                                                                                                                                                                                  |
| Dépendances                               | `npm audit --omit=dev`                                | 0 vulnérabilité ; `three` 0.187.0 et `@types/three` 0.187.0 (MIT), versions exactes                                                                                                                                                                                                                                                                                                                      |
| Intégration continue (pull request n° 41) | GitHub Actions                                        | Trois jobs verts (run 47236098956) : vérifications (lint, types, tests unitaires et d'intégration, migrations, construction), bout en bout (Playwright), images Docker avec sauvegarde et restauration                                                                                                                                                                                                   |

Ce que les tests prouvent notamment :

- **Géométrie et calculs** : emprise d'une partie tournée, terrain à contours, relief (hauteur en un point, pinceau qui monte, creuse, aplanit, adoucit), rigole qui remonte signalée au centimètre près, bases des niveaux et sous-sols, position du soleil (midi d'été et soir d'hiver à Bruxelles), bilans d'un réseau (couverture, autonomie sur réserve), détail pièce par pièce rangé par niveau, chauffages comparés sur dix ans, échéances au calendrier, mesure illisible qui ne conclut rien, moments du projet (aujourd'hui, jusqu'à une phase, tout).
- **Base** : poser une partie crée son espace (ou reprend un espace libre, jamais deux fois le même) ; une partie hors du terrain est refusée ; déplacer un bâtiment déplace ses pièces ; un niveau ne s'enlève que vide et au bord ; renommer une partie renomme son espace ; retirer archive la partie et ses pièces sans toucher à l'espace, et la remise les ramène ; une pièce retirée seule se remet seule, mais pas avant son bâtiment ; les étapes types deviennent des tâches reliées ; la place des fenêtres est retenue ; les lignes prennent le réseau de leur sorte ; les flux s'additionnent dans la vue ; un geste d'entretien sur une serrure est refusé dès l'écriture.
- **Entretien du Homestead** : une règle au calendrier due crée une tâche une seule fois, puis attend qu'elle soit fermée, note la date et revient au délai suivant ; une règle sur capteur agit au **passage** hors limites, une seule fois, et se réarme quand la mesure revient ; une valeur illisible ne fait rien ; la notification ne dit pas la mesure ; les événements disent le déclencheur et l'action, jamais un nom.
- **Parcours** : une maison posée d'un clic dans la vue 3D, renommée, un étage et une pièce ajoutés, le niveau regardé ; toutes les fenêtres s'ouvrent ; une fenêtre fermée et une autre déplacée au clavier restent ainsi après rechargement, puis « Remettre les fenêtres en place » ; une consommation estimée lue dans la vue Électricité ; une condition d'entretien posée et marquée faite ; une rigole tracée et sa pente dans la vue Eau ; deux chauffages comparés, le moins cher signalé, un choisi ; une pièce retirée puis remise ; sur téléphone, pas d'édition et des fenêtres empilées ; aucune violation WCAG 2.2 AA.

## Limites de cette vérification

- **Rendu réel** : les tests tournent en WebGL logiciel ; la fluidité se juge sur le Mac et l'iPhone d'Alex.
- **Capteurs réels** : l'entretien sur capteur est vérifié avec une copie fictive de Home Assistant ; le vrai pH de la piscine viendra d'un vrai capteur.
- **Esthétique** : le style méditerranéen se juge à l'œil, sur les captures puis sur le vrai plan.

## 2. À vérifier par Alex (NAS, Mac, iPhone)

Prérequis : recettes des lots 00 à 09 validées ; thème « clair et calme » (n° 40) fusionné ; lot 10 déployé ([mise à jour sur le NAS](../lots/LOT-10.md#mise-à-jour-sur-le-nas)) ; worker en marche.

### Le plan

- [ ] Homestead › Plan 3D : la vue s'ouvre, tourne à la souris et au trackpad, zoome ; « Du dessus » et « Vue 3D ».
- [ ] « Modifier le plan » › Terrain : les dimensions du terrain visé (ou ses contours), sa position, le nord.
- [ ] Poser la maison principale, l'annexe, la bibliothèque ; leur donner leur taille, leur toit, leurs arcades.
- [ ] Ajouter un étage et un sous-sol à la maison ; y poser les pièces ; « Sans toits » et les boutons de niveaux.
- [ ] Poser un cloître, un kiosque, des bacs, la serre, la piscine naturelle, une citerne ; quelques cyprès et oliviers.
- [ ] Modeler le relief (une butte, une pente) ; tracer une rigole qui descend, puis une qui remonte : l'avertissement de la vue Eau.
- [ ] Le curseur du soleil : les ombres tournent avec l'heure et changent avec la saison.

### Les fenêtres

- [ ] Clic sur la cuisine : toutes les fenêtres s'ouvrent ; en déplacer deux, en fermer une ; rouvrir la page : elles sont restées.
- [ ] Une pièce reliée à une zone de Home Assistant : ses appareils dans « Actions », allumer une lumière.
- [ ] Une partie planifiée : « Ajouter les étapes types », le budget de l'espace, « Ouvrir la fiche de l'espace ».
- [ ] Un bac relié au potager : ses plantes et ce qui est à semer, planter ou récolter ce mois-ci.

### Réseaux et entretien

- [ ] Quelques estimations (cuisine, bureau, lampadaires du kiosque, pompe de la piscine) ; la vue Électricité : le bilan à gauche, la maison dépliée niveau par niveau.
- [ ] La vue Chaleur : deux ou trois options, le besoin de l'architecte s'il est connu.
- [ ] Une condition d'entretien au calendrier (skimmer chaque semaine de mai à septembre) : la tâche arrive le matin.
- [ ] Une condition sur capteur (pH de la piscine) quand le capteur existe : une seule notification au passage hors limites.

### iPhone

- [ ] Homestead › Plan 3D : la vue tourne au doigt, « Ouvrir » une partie, fenêtres empilées sous la vue ; pas de « Modifier le plan ».

Recette signée par Alex le : ****\_\_****
