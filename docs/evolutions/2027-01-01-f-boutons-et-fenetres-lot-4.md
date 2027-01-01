# Des boutons à la place des formulaires, lot 4 : Objectifs et fiche d'un bien

- **Date** : 1er janvier 2027
- **Branche** : `claude/boutons-fenetres-lot-4`, partie de `main`. Indépendante de la pull request #392 (lots 2 et 3) : aucun fichier de code en commun.
- **Demande d'Alex** : la même que les lots précédents (30/12, variante B validée le 01/01) ; règle du 01/01 : ne jamais supprimer de fonctionnalité.

## Ce qui change

| Page                                       | Bouton                                                                                                    | Ce qu'il ouvre                                                                                          |
| ------------------------------------------ | --------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| Objectifs › Perso                          | « + Ajouter à apprendre »                                                                                 | l'apprentissage                                                                                         |
| Objectifs › Finance                        | « + Nouvel objectif » ; « En cours » prend toute la largeur                                               | l'objectif de finance                                                                                   |
| Objectifs › Carrière                       | « + Un autre projet » ; « Ajouter un objectif » dans chaque cadre (une fenêtre à la place du bloc replié) | le premier objectif d'un projet ; l'objectif d'un cadre                                                 |
| Finances › fiche d'un bien                 | « + Ajouter » (menu)                                                                                      | un bail, une charge, un prêt (si le bien est à moi), un mouvement à la main, un problème ou des travaux |
| Finances › fiche d'un bien, bloc « Fiche » | « Modifier la fiche »                                                                                     | la fiche du bien                                                                                        |

Le bloc « Fiche » d'un bien montre maintenant ce qui est noté, en clair (surface, chambres, année, date et prix d'achat, frais, valeur, loyer attendu, PEB, revenu cadastral, notes) ; avant, c'était le formulaire entier, ouvert en haut de la page.

Non touché, exprès : « Modifier ou retirer » sous chaque bail, charge et prêt (déjà replié sous sa ligne), l'indexation du loyer, « Rattacher une transaction d'Actual » (un bloc à plusieurs gestes, déjà replié), le simulateur d'achat, Objectifs › Pilotage (le bilan du mois est le geste de la page).

À savoir : sur un bien tout neuf, les formulaires « Ajouter un bail », « une charge » et « Noter un problème » s'ouvraient seuls tant que la liste était vide. Ils sont maintenant dans « + Ajouter » comme les autres ; les blocs vides disent quoi noter.

## Comment c'est fait

`AddMenu` et `DialogButton` (lot 1). Aucun composant nouveau, aucune migration, aucune route, aucune action.

## Tests

Bout en bout : `finances-biens` et `objectifs` passent par les fenêtres.

## Reste

Maison, fiche d'un voyage (étapes, compagnons) ; Contacts et Inventaire quand leurs chantiers en cours seront fusionnés ; Réglages avec sa refonte (autre session).
