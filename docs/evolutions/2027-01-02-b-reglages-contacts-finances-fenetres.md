# Réglages, étape 6 (suite) : Contacts et Finances dans des fenêtres

Date : 02/01/2027. Branche : `claude/reglages-contacts-finances-fenetres`. Contient déjà la PR #413 (Agenda). Règle 8 des Réglages.

## Réglages › Contacts

- « Contacts iCloud » montre son état et un bouton (« Brancher les contacts iCloud » ou « Remplacer les identifiants ») ; les identifiants se saisissent dans une fenêtre.
- Inchangés : les envois vers iCloud et les carnets d'adresses (listes à un geste par ligne), l'import LinkedIn (un fichier et un bouton).

## Réglages › Finances

| Bloc                  | Avant                                                           | Maintenant                                                                                                                              |
| --------------------- | --------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| Actual Budget         | adresse, mot de passe puis choix des budgets posés dans la page | les budgets branchés et un bouton « Brancher Actual » (ou « Brancher un autre budget ») ; la fenêtre reste ouverte entre ses deux temps |
| Mot de passe d'Actual | le champ posé dans la page                                      | un bouton « Changer le mot de passe »                                                                                                   |
| Accès bancaires       | date et durée sous chaque compte                                | un bouton « Noter l'accès » par compte                                                                                                  |

- Inchangés : l'entité de chaque budget (un menu et « Changer ») et le classement par Claude (des interrupteurs, qui disent eux-mêmes leur état).
- La confirmation d'identité de moins de 30 minutes reste demandée avant le branchement et le mot de passe, comme avant.

Mêmes formulaires, mêmes routes : aucune fonctionnalité retirée, aucune migration.

## Vérifié

- `npm run check`.
- Bout en bout en local : `lot-4` (brancher Actual en deux temps par la fenêtre, noter un accès bancaire) avec ses dépendances, et `reglages-accueil` (fenêtre des contacts iCloud), 51 réussis.

## Reste

Documents, Maison, Photos, Notes, IA, Budget, Tâches, Hub, Streameo, Sport, Proches, Agents, Raccourcis.
