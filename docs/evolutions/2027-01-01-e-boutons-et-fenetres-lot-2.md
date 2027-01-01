# Des boutons à la place des formulaires, lot 2 : Homestead, Hall of Fame, Voyages

- **Date** : 1er janvier 2027
- **Branche** : `claude/boutons-fenetres-lot-2`, partie de `claude/sante-boutons-pop-ups` (#382) : elle a besoin de `AddMenu` et `DialogButton`. À fusionner **après #382**.
- **Demande d'Alex** : la même que le lot 1 (30/12, variante B validée le 01/01) ; règle du 01/01 : ne jamais supprimer de fonctionnalité.

## Ce qui change

Le panneau « Ajouter … » de chaque page disparaît de la page ; son formulaire, inchangé, s'ouvre en fenêtre depuis le bouton en haut à droite. La liste qui partageait la ligne avec lui prend toute la largeur.

| Page                          | Bouton                                                                                                                   | Ce qu'il ouvre                  |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------ | ------------------------------- |
| Homestead                     | « + Ajouter » (menu)                                                                                                     | un espace, un élément à prévoir |
| Homestead › Potager           | « + Ajouter une plante »                                                                                                 | la plante                       |
| Homestead › Terrains          | « + Ajouter une annonce » ; « Modifier les critères » dans le bloc Critères, qui montre maintenant les critères en clair | l'annonce ; les critères        |
| Homestead › fiche d'un espace | « Ajouter un élément » et « Modifier l'espace », dans leurs blocs                                                        | l'élément ; l'espace            |
| Hall of Fame                  | « + Ajouter un trophée »                                                                                                 | le trophée                      |
| Hall of Fame › Objectifs      | « + Nouvel objectif »                                                                                                    | l'objectif                      |
| Hall of Fame › Billets        | « + Ranger un billet »                                                                                                   | le billet                       |
| Voyages                       | « + Nouveau voyage »                                                                                                     | le voyage                       |
| Voyages › Lieux               | « + Ajouter un lieu »                                                                                                    | le lieu                         |
| Voyages › Souhaits            | « + Ajouter un souhait »                                                                                                 | le souhait                      |

Non touché, exprès : les saisies d'une seule ligne qui sont le geste de la page (coller une trouvaille, une ligne de bucket list), les trajets de train habituels, la modification d'une plante (déjà repliée sous sa ligne).

## Comment c'est fait

Aucun composant nouveau : `AddMenu` et `DialogButton` du lot 1. Aucune migration, aucune route, aucune action.

## Tests

Bout en bout : `lot-06`, `lot-07` et `atlas-import` passent par les fenêtres (`tests/e2e/fenetres.ts`, aide `openOnly` ajoutée pour un bouton direct).

## Reste

Sport (matériel, séances, planifier), Finances › Biens, Objectifs, Tâches › Projets, Habitudes, Citations, Maison ; Contacts et Inventaire quand leurs chantiers en cours seront fusionnés ; Réglages avec sa refonte (autre session, règle 7 de sa maquette).
