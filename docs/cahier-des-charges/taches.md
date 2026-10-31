# Tâches

| Lot | Difficulté | Urgence | État    | Identifiant |
| --- | ---------- | ------- | ------- | ----------- |
| 1   | 3/5        | 5/5     | À venir | `taches`    |

Le gestionnaire de tâches de SYLAS, relié à l'agenda, aux mails et aux hubs business.

## Fonctionnalités

- Catégories en menu déroulant.
- Urgence calculée (échéance × importance).
- Vues Aujourd'hui / Par contexte / En attente / Un jour peut-être.
- Récurrences et sous-tâches.
- Créées et fermées par les mails et les actions d'Alex.
- Liées aux événements de l'agenda (préparation, suivi).
- Capture rapide (Siri, partage iOS, photo).

## Données et connecteurs

SYLAS, mails, agenda, Raccourcis iOS ; import Notion (Task Manager, Projects & Tasks ; listes Urgent, To Do later, Lore).

## Automatisations

| Automatisation            | Déclencheur → résultat                                                                                                                                                  | Lot |
| ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --- |
| Capture rapide            | « Dis Siri, note dans SYLAS… », partage iOS, photo d'un ticket → l'IA range en tâche, note ou document                                                                  | 1   |
| Échéances récurrentes     | Obligations datées (AG et comptes annuels des ASBL, registre UBO, assurances, licences Sportéa et BPCF, impôts, carte d'identité) → tâche créée quelques semaines avant | 1   |
| Mail → tâche              | Mail « action requise » → tâche avec échéance extraite, liée au mail, au contact et au business                                                                         | 2   |
| En attente de réponse     | Demande envoyée → suivi « en attente » ; relance proposée après 5 jours sans réponse ; fermé seul quand la réponse arrive                                               | 2   |
| Tâche fermée par l'action | Réponse au mail ou rendez-vous passé → la tâche liée passe à « fait », ou SYLAS demande                                                                                 | 2   |

## Éléments

Types inscrits dans la table `items` (catalogue `src/lib/items/kinds.ts`) : `task` (Tâche).

## Liens avec les autres modules

Agenda, Mails, CRM, Méga hub, Notes, Homestead.

## Contrat du module (à compléter au début de son lot)

Tables, événements émis et écoutés, écrans, connecteurs, tests et critères de recette — voir [src/domains/README.md](../../src/domains/README.md).
