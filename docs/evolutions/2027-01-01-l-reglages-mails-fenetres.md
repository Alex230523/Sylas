# Réglages, étape 6 (début) : les boîtes mail se règlent dans une fenêtre

Date : 01/01/2027. Branche : `claude/reglages-mails-fenetres`. Règle 8 des Réglages : on modifie par un bouton qui ouvre une fenêtre.

## Ce qui change dans Réglages › Mails

| Bloc               | Avant                                                                | Maintenant                                                                                                                                                      |
| ------------------ | -------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Boîtes branchées   | un formulaire ouvert sous chaque boîte (nom, contexte, archive, tri) | trois lignes par boîte : son état, puis « Contexte · tri par l'IA · archive importée », et un bouton « Modifier » qui ouvre le même formulaire dans une fenêtre |
| Brancher une boîte | le formulaire posé dans la page                                      | un bouton « Brancher une boîte » qui ouvre le même formulaire dans une fenêtre                                                                                  |

- « Réautoriser » reste sur la ligne de la boîte : c'est le geste attendu quand elle le demande.
- « Débrancher » est dans la fenêtre « Modifier », avec la même confirmation qu'avant.
- La fenêtre se ferme quand l'enregistrement a réussi ; « Boîte mise à jour. » s'affiche à côté du bouton.
- Les formulaires, les routes et les actions sont les mêmes : aucune fonctionnalité retirée, aucune migration.

Composants : `DialogButton` de `src/components/add-menu.tsx` (le même que les fenêtres des autres modules).

## Vérifié

- `npm run check`.
- Bout en bout en local : `lot-2` (brancher Gmail et Outlook, chaque échec expliqué, par la fenêtre), `v7-mails-reponses` (modifier une boîte par la fenêtre, puis les signatures), `v7-mails-style`, `reglages-accueil`.
- Le compte fictif de `v7-mails-reponses` n'avait pas de date de début de tri, qu'un vrai compte a toujours : elle est ajoutée au jeu d'essai, sans quoi l'enregistrement était refusé.

## Reste, pour Mails

- Signatures : deux éditeurs ouverts par boîte. À passer en lignes « Complète », « Courte » et leur bouton.
- Mon style personnel, règles de classement, expéditeurs : à regarder bloc par bloc.
- Applications Google et Microsoft, mails anciens : déjà repliés dans « Avancé ».

Puis les autres pages de réglage, une par une.
