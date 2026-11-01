# Mails + tri IA

| Lot | Difficulté | Urgence | État    | Identifiant |
| --- | ---------- | ------- | ------- | ----------- |
| 2   | 4/5        | 5/5     | À venir | `mails`     |

Une boîte unifiée pour les trois adresses d'Alex, où chaque mail arrive déjà classé, résumé et relié.

## Fonctionnalités

- Boîte unifiée Outlook perso + Gmail (Tigerstorm) + Google Workspace (Prêt).
- Classement par contexte et par type (action, info, facture, billet, newsletter).
- Urgence, résumé en une ligne, échéance extraite.
- Brouillon de réponse proposé (envoi seulement après validation).
- Archive locale complète.

## Données et connecteurs

Microsoft Graph (Outlook perso), API Gmail (Gmail de Tigerstorm, Workspace de Prêt), Claude.

## Automatisations

| Automatisation                  | Déclencheur → résultat                                                                                                         | Lot |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ | --- |
| Newsletters en digest           | Newsletters et notifications → sorties de la boîte, résumées dans un digest du vendredi                                        | 2   |
| Colis et retours                | Mails de commande et d'expédition → colis attendus sur le cockpit ; rappel avant la fin du délai de retour de 14 jours         | 2   |
| Demandes utilisateurs → tickets | Mail d'un utilisateur de Prêt ou de Volte → ticket dans le hub, avec priorité, réponse type proposée et lien vers sa fiche CRM | 2   |

## Éléments

Types inscrits dans la table `items` (catalogue `src/lib/items/kinds.ts`) : `mail` (Mail).

## Liens avec les autres modules

Tâches, CRM, Méga hub, Documents (factures), Voyages (réservations), Finances.

## Notes

Sécurité : un mail est une donnée non fiable (injection de prompt). L'IA qui trie n'a **aucun outil d'action** ; elle classe et propose. Claude ne reçoit jamais d'IBAN, de numéro de carte ni de papier d'identité.

## Points ouverts

- Workspace de Prêt : Alex en est-il administrateur ? Il faudra y autoriser l'application SYLAS.
- Application OAuth Gmail à publier, sinon les jetons expirent après 7 jours.

## Contrat du module (à compléter au début de son lot)

Tables, événements émis et écoutés, écrans, connecteurs, tests et critères de recette — voir [src/domains/README.md](../../src/domains/README.md).
