# Des boutons à la place des formulaires, lot 5 : la fiche d'un voyage

- **Date** : 1er janvier 2027
- **Branche** : `claude/boutons-fenetres-lot-5`, partie de `main`. Indépendante de la pull request #396 (lot 4).
- **Demande d'Alex** : la même que les lots précédents (30/12, variante B validée le 01/01) ; règle du 01/01 : ne jamais supprimer de fonctionnalité.

## Ce qui change

| Bouton, en haut de la fiche                              | Ce qu'il ouvre                                                                 | Avant                                    |
| -------------------------------------------------------- | ------------------------------------------------------------------------------ | ---------------------------------------- |
| « + Ajouter » › Une étape                                | l'étape de l'itinéraire                                                        | bloc replié sous l'itinéraire            |
| « + Ajouter » › Un accompagnant (si le carnet est actif) | la personne et l'étape                                                         | bloc replié sous les accompagnants       |
| « Modifier le voyage »                                   | nom, destination, dates, budget, monnaie, taux, trek, et « Retirer le voyage » | formulaire entier posé en bas de la page |

Un voyage marqué « trek » porte maintenant la mention « Trek » en haut de sa fiche : cela ne se voyait que dans le formulaire.

Non touché, exprès : le carnet de voyage (l'écrire est le geste de ce bloc), les dépenses à relier, les photos. La page Maison n'a pas de bloc de saisie : « Ajouter un appareil connecté » est un mode d'emploi, visé par un lien du plan 3D.

## Comment c'est fait

`AddMenu` et `DialogButton` (lot 1). Aucun composant nouveau, aucune migration, aucune route, aucune action.

## Tests

Bout en bout : `lot-05` (voyage marqué « trek »), `lot-06` (étape) et `atlas-import` (accompagnant, budget dans une autre monnaie) passent par les fenêtres.

## Reste

Contacts et Inventaire quand leurs chantiers en cours seront fusionnés ; Réglages avec sa refonte (autre session).
