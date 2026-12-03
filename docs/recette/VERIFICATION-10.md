# Recette du lot 10 — Plan 3D du Homestead

## 1. Vérifié automatiquement (4 décembre 2026)

Sur la machine de développement (Node.js 22.23, PostgreSQL 18.6 embarqué, Chrome for Testing avec WebGL logiciel), branche `lot-10-homestead-3d` :

| Contrôle                                  | Commande                                              | Résultat |
| ----------------------------------------- | ----------------------------------------------------- | -------- |
| Lint, mise en forme, types                | `npm run check`                                       | RESULTAT_CHECK |
| Tests unitaires                           | `npm test`                                            | RESULTAT_UNIT |
| Tests d'intégration (PostgreSQL 18)       | `npm run test:integration`                            | RESULTAT_INT |
| Construction de production                | `npm run build` (dans `npm run test:e2e`)             | RESULTAT_BUILD |
| Parcours de bout en bout + axe            | `npm run test:e2e`                                    | RESULTAT_E2E |
| Données de démonstration                  | `npm run demo:seed` ×2                                | RESULTAT_DEMO |
| Écrans                                    | Captures grand écran et iPhone (`SYLAS_E2E_CAPTURES`) | RESULTAT_ECRANS |
| Dépendances                               | `npm audit --omit=dev`                                | RESULTAT_AUDIT |
| Intégration continue                      | GitHub Actions                                        | RESULTAT_CI |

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
