# Des boutons à la place des formulaires, lots 2 et 3 : Homestead, Hall of Fame, Voyages, puis Sport, Biens, Habitudes, Citations, Projets

- **Date** : 1er janvier 2027
- **Branche** : `claude/boutons-fenetres-lot-2`, partie du lot 1 (#382, fusionné le 1er janvier), dont elle reprend `AddMenu` et `DialogButton` ; `main` y est fusionné.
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
| Sport › Matériel              | « + Ajouter du matériel »                                                                                                | le matériel                     |
| Sport › Séances               | « + Ajouter une séance »                                                                                                 | la séance                       |
| Finances › Biens              | « + Ajouter un bien »                                                                                                    | le bien                         |
| Journal › Habitudes           | « + Ajouter une habitude »                                                                                               | l'habitude                      |
| Notes › Citations             | « + Ajouter une citation » ; la citation du jour prend toute la largeur                                                  | la citation                     |
| Tâches › Projets              | « + Nouveau projet »                                                                                                     | le projet                       |

## Un lien vers un formulaire ouvre sa fenêtre

Des liens visaient un formulaire par son ancre : « en fixer un » (Objectifs › Perso → `/hall-of-fame/objectifs#ajouter`), « Préparer un trek dans Voyages » (`/voyages#nouveau`), « Démarrer la séance » (fiche d'Aujourd'hui → `/sport/seances#ajouter`). Le formulaire n'étant plus dans la page, `AddMenu` ouvre la fenêtre dont l'identifiant est l'ancre de l'adresse. Si la page a gardé un bloc de ce nom (la liste des rendez-vous du dossier médical), le lien vise ce bloc et rien ne s'ouvre.

Non touché, exprès : les saisies d'une seule ligne qui sont le geste de la page (coller une trouvaille, une ligne de bucket list), les trajets de train habituels, la modification d'une plante (déjà repliée sous sa ligne), Sport › Planifier (le formulaire est la page), l'entretien et la modification d'un matériel ou d'une habitude (déjà sous leur ligne).

## Comment c'est fait

Aucun composant nouveau : `AddMenu` et `DialogButton` du lot 1, plus l'ouverture par l'ancre dans `AddMenu`. Aucune migration, aucune route, aucune action.

## Tests

Bout en bout : `socle`, `lot-05`, `lot-06`, `lot-07`, `finances-biens` et `atlas-import` passent par les fenêtres ; `lot-06` vérifie l'ouverture par l'ancre et son contraire (`tests/e2e/fenetres.ts`, aide `openOnly` ajoutée pour un bouton direct).

## Reste

Objectifs (perso, finance, pilotage), Maison, fiches détaillées (un bien, un voyage) ; Contacts et Inventaire quand leurs chantiers en cours seront fusionnés ; Réglages avec sa refonte (autre session).
