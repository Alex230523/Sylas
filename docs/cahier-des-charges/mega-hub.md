# Méga hub business

| Lot | Difficulté | Urgence | État    | Identifiant |
| --- | ---------- | ------- | ------- | ----------- |
| 2   | 3/5        | 4/5     | À venir | `mega-hub`  |

Le prolongement des hubs de gestion de Powerchair Manager, Prêt, Volte (et de toute future app), plus un espace Tigerstorm.

## Fonctionnalités

- Toutes les tâches et demandes des apps dans une seule liste, triable par urgence et par app, avec « ouvrir dans l'app ».
- Finances, tâches, demandes des utilisateurs reçues par mail, accès CRM, documents, échéances.
- Point hebdo rédigé par l'IA.
- Activité GitHub.
- Agir dans une app (fermer une tâche, répondre) seulement après validation d'Alex.

## Données et connecteurs

API de chaque app (contrat SYLAS), mails, tâches, CRM, Actual Budget, GitHub.

## Automatisations

| Automatisation       | Déclencheur → résultat                                                                                                                                                                 | Lot |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --- |
| Méga hub synchronisé | Toutes les 5 minutes → tâches, demandes et indicateurs de Powerchair Manager, Prêt et Volte récupérés par leur API ; une tâche fermée dans SYLAS se ferme dans l'app, après validation | 2   |

## Éléments

Types inscrits dans la table `items` (catalogue `src/lib/items/kinds.ts`) : `app_task` (Tâche d'app), `app_request` (Demande utilisateur).

## Liens avec les autres modules

Tâches, Mails, CRM, Finances.

## Notes

**Le contrat SYLAS** : chaque app expose une petite API standard (tâches, demandes des utilisateurs, indicateurs, finances, événements), protégée par une clé propre à SYLAS, décrite par un paquet TypeScript partagé. SYLAS va chercher, l'app ne pousse rien. Une nouvelle app rejoint le méga hub quand Alex ajoute son adresse et sa clé dans SYLAS, sans toucher au code.

## Contrat du module (à compléter au début de son lot)

Tables, événements émis et écoutés, écrans, connecteurs, tests et critères de recette — voir [src/domains/README.md](../../src/domains/README.md).
