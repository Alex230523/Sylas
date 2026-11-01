# CRM perso/pro

| Lot | Difficulté | Urgence | État    | Identifiant |
| --- | ---------- | ------- | ------- | ----------- |
| 3   | 3/5        | 4/5     | À venir | `crm`       |

Les personnes et organisations de la vie d'Alex, avec l'historique automatique des échanges.

## Fonctionnalités

- Personnes et organisations, relations.
- Historique automatique des échanges (mails, rendez-vous), dernière interaction.
- Rappels (anniversaires, relances).
- Champs libres (idées cadeaux…).
- Filtres multicritères.

## Données et connecteurs

Contacts iCloud (CardDAV), mails, agenda.

## Automatisations

| Automatisation             | Déclencheur → résultat                                                                                 | Lot |
| -------------------------- | ------------------------------------------------------------------------------------------------------ | --- |
| Préparation de rendez-vous | 1 h avant un rendez-vous → fiche : qui est la personne, derniers échanges, tâches ouvertes avec elle   | 3   |
| Relances CRM               | Anniversaire, ou personne importante sans nouvelles depuis un délai choisi → suggestion de message     | 3   |
| Anniversaire → cadeau      | 3 semaines avant un anniversaire → idées tirées du CRM et de la wishlist de la personne, tâche d'achat | 3   |

## Éléments

Types inscrits dans la table `items` (catalogue `src/lib/items/kinds.ts`) : `person` (Personne), `organization` (Organisation).

## Liens avec les autres modules

Mails, Agenda, Tâches, Méga hub, Inventaire (wishlist).

## Contrat du module (à compléter au début de son lot)

Tables, événements émis et écoutés, écrans, connecteurs, tests et critères de recette — voir [src/domains/README.md](../../src/domains/README.md).
