# Agenda

| Lot | Difficulté | Urgence | État    | Identifiant |
| --- | ---------- | ------- | ------- | ----------- |
| 1   | 3/5        | 5/5     | À venir | `agenda`    |

Une extension d'Apple Calendar, synchronisée dans les deux sens : SYLAS ne remplace pas le calendrier de l'iPhone, il l'enrichit.

## Fonctionnalités

- Ajout, modification et suppression synchronisés dans les deux sens avec Apple Calendar.
- Couleurs par contexte.
- Glisser une tâche dans un créneau.
- Tâches liées à chaque événement (préparation, suivi).
- Calendrier de Powerchair Manager (matchs, entraînements) intégré.

## Données et connecteurs

iCloud CalDAV (mot de passe d'application), calendrier de Powerchair Manager.

## Automatisations

| Automatisation                   | Déclencheur → résultat                                                                                                                            | Lot |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- | --- |
| Événement → préparation et suivi | Réunion, match ou voyage dans l'agenda → tâches de préparation créées avant (depuis un modèle), tâches de suivi après, toutes liées à l'événement | 1   |
| Calendrier Tigerstorm            | Abonnement au calendrier de Powerchair Manager → matchs et entraînements dans l'agenda, avec leurs tâches (transport, matériel)                   | 1   |
| Semaine planifiée                | Dimanche → créneaux proposés pour les tâches prioritaires et les séances ; validation en un clic, SYLAS les écrit dans Apple Calendar             | 2   |
| Tâche → créneau                  | Tâche avec durée estimée → SYLAS propose un créneau libre et l'écrit dans Apple Calendar                                                          | 2   |

## Éléments

Types inscrits dans la table `items` (catalogue `src/lib/items/kinds.ts`) : `event` (Événement).

## Liens avec les autres modules

Tâches (préparation, suivi), CRM (participants), Voyages, Notes (comptes rendus), Sport (séances).

## Notes

Limite connue : iCloud s'ouvre aux applications tierces par CalDAV avec un mot de passe d'application, qui exige la double authentification sur le compte Apple.

## Points ouverts

- Écriture dans Apple Calendar : toujours après validation d'Alex (plan : « l'IA propose, tu valides »).

## Contrat du module (à compléter au début de son lot)

Tables, événements émis et écoutés, écrans, connecteurs, tests et critères de recette — voir [src/domains/README.md](../../src/domains/README.md).
