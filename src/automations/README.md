# `src/automations` — automatisations

Ce qui relie plusieurs modules : une automatisation lit un module par sa fonction publique et agit par celle d'un autre, sans toucher leurs tables. Le centre d'automatisations du lot 2 transformera les 38 automatisations du plan directeur en règles « quand… alors… », chacune avec un interrupteur, un journal d'exécution et un bouton « tester » ([cahier des charges](../../docs/cahier-des-charges/automatisations.md)).

## Livré au lot 1

| Fichier                | Automatisation                                                                                                                                               | Déclenchement                                                          |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------- |
| `event-preparation.ts` | « Événement → préparation et suivi » : les modèles de tâches (Réglages › Tâches) s'appliquent aux occurrences des 14 prochains jours, une seule fois chacune | Worker, toutes les 10 minutes et après chaque synchronisation d'agenda |
| `plan-task.ts`         | « Glisser une tâche dans un créneau » : événement (envoyé à Apple Calendar), lien « Planifiée dans », jour prévu, en une transaction                         | Action d'Alex (glisser-déposer ou « Planifier »)                       |

L'échéance récurrente (« tâche créée quelques semaines avant ») ne relie qu'un module : elle vit dans `src/domains/tasks/deadlines.ts`.

## Ce que le socle fournit

- **Le journal d'événements** (`src/lib/events`) : chaque changement dans SYLAS est un événement typé, écrit dans la même transaction que le changement.
- **La lecture sans trou** (`consumeEvents` / `drainEvents`) : le moteur du lot 2 sera un consommateur avec son curseur ; garantie « au moins une fois ».
- **Le réveil immédiat** (`LISTEN sylas_events`) et le planificateur du worker.
- **L'auteur `automation:<règle>`** pour l'audit et les liens créés par une règle (ex. `automation:preparation-evenements`).

## Règles

- Une automatisation ne fait jamais d'action **sortante** (mail, paiement, écriture dans une app) sans validation d'Alex : elle crée une proposition. (`plan-task.ts` écrit dans Apple Calendar parce qu'Alex vient de le demander.)
- Une automatisation est idempotente (un événement peut être relu, le worker repasse).
- Exception livrée hors moteur : « Santé du système » (`src/lib/system/health.ts`), qui doit fonctionner même si le moteur est en panne.
