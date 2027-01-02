# Réglages, étape 6 (suite) : l'Agenda se branche dans une fenêtre, fin de Mails

Date : 02/01/2027. Branche : `claude/reglages-agenda-fenetres`. Contient déjà la PR #411 (signatures). Règle 8 des Réglages.

## Réglages › Agenda

| Bloc                    | Avant                                                        | Maintenant                                                                                                                                  |
| ----------------------- | ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------- |
| Apple Calendar (iCloud) | identifiant et mot de passe d'application posés dans la page | l'état, et un bouton « Connecter Apple Calendar » (ou « Remplacer les identifiants ») qui ouvre le formulaire dans une fenêtre              |
| Google Agenda           | le formulaire posé dans la page                              | les agendas branchés, « Reconnecter » sur la ligne quand Google le demande, et un bouton « Brancher un agenda Google » qui ouvre la fenêtre |
| Parasport Manager       | le lien d'abonnement posé dans la page                       | l'état, et un bouton « S'abonner » (ou « Remplacer le lien ») qui ouvre la fenêtre                                                          |

Les envois et la table des calendriers ne changent pas : ce sont des listes, avec un geste par ligne.

## Réglages › Mails

« Relier un expéditeur » s'ouvre dans une fenêtre. Les règles de classement et les expéditeurs bloqués étaient déjà des listes à un geste par ligne : rien à changer. La page Mails suit maintenant la règle 8 en entier, hors « Avancé » (applications Google et Microsoft, mails anciens), replié.

Mêmes formulaires, mêmes routes : aucune fonctionnalité retirée, aucune migration.

## Vérifié

- `npm run check`.
- Bout en bout en local : `lot-2` (Google Agenda par la fenêtre, aller et retour du fournisseur) et `reglages-accueil` (fenêtres d'Apple Calendar et de Parasport Manager, relier puis délier un expéditeur), 35 réussis.

## Reste

Les autres pages de réglage, une par une : Contacts, Finances, Documents, Maison, Photos, Notes, IA, Budget, Tâches, Hub, Streameo, Sport, Proches, Agents, Raccourcis.
