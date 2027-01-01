# Des boutons à la place des formulaires, lot 6 : Contacts et Inventaire

- **Date** : 1er janvier 2027
- **Branche** : `claude/boutons-fenetres-lot-6`, partie de `main`. Indépendante de la pull request #403 (lot 5).
- **Demande d'Alex** : la même que les lots précédents (30/12, variante B validée le 01/01) ; règle du 01/01 : ne jamais supprimer de fonctionnalité.

## Ce qui change

| Page                                               | Bouton                                                      | Ce qu'il ouvre                                                                                    |
| -------------------------------------------------- | ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| Fiche d'un contact, en haut, dans tous les onglets | « + Ajouter » (menu)                                        | un échange, un rendez-vous, un poste ou une fonction, un lien avec quelqu'un, une relation simple |
| Arbre généalogique                                 | « + Ajouter un proche »                                     | le lien de famille                                                                                |
| Organisations                                      | « + Créer une organisation » ; « Personnes » remonte à côté | l'organisation                                                                                    |
| Fiche d'une organisation                           | « Relier à un projet », dans son bloc                       | le projet et la relation                                                                          |
| Inventaire                                         | « + Ajouter un objet » ; la liste prend toute la largeur    | l'objet                                                                                           |
| Fiche d'un objet                                   | « Modifier la fiche » ; la fiche se lit maintenant en clair | l'objet                                                                                           |
| Fiche d'un objet, fiche d'un livre                 | « Noter un prêt »                                           | le prêt                                                                                           |

Avant, un poste ou un lien ne se notait que dans son onglet ou dans la vue relationnelle.

Les liens « Proposer un rendez-vous » (contacts à reprendre, contacts sur place d'un voyage) ouvrent directement la fenêtre du rendez-vous, par l'ancre `#ajouter-rendez-vous`.

Non touché, exprès : « Modifier la fiche » d'un contact et les réglages d'une organisation (déjà repliés), compétences, profils, moyens de contact et liens (la liste est aussi l'éditeur), suivi et cadeaux, fiche d'un livre, catégories d'objets, consommables, wishlist.

## Comment c'est fait

`AddMenu` et `DialogButton` (lot 1). Les formulaires du rendez-vous et du poste perdent leur bloc repliable : la fenêtre le remplace. Aucun composant nouveau, aucune migration, aucune route, aucune action.

## Tests

Bout en bout : `lot-03`, `lot-08`, `lot-09`, `lot-12b`, `lot-14b`, `v7-annuaire`, `v7-chemins` et `v7-contacts-details` passent par les fenêtres ; `lot-14b` vérifie l'ouverture du rendez-vous par l'ancre.

## Reste

Réglages, avec sa refonte (autre session).
