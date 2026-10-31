# `src/automations` — moteur de règles (lot 2)

Vide au lot 0. Le centre d'automatisations du lot 2 transformera les 38 automatisations du plan directeur en règles « quand… alors… », chacune avec un interrupteur, un journal d'exécution et un bouton « tester » ([cahier des charges](../../docs/cahier-des-charges/automatisations.md)).

## Ce que le socle fournit déjà

- **Le journal d'événements** (`src/lib/events`) : chaque changement dans SYLAS est un événement typé, écrit dans la même transaction que le changement.
- **La lecture sans trou** (`consumeEvents` / `drainEvents`) : le moteur sera un consommateur avec son curseur ; un événement validé par une transaction lente ne peut pas être sauté ; garantie « au moins une fois ».
- **Le réveil immédiat** (`LISTEN sylas_events`) et le planificateur du worker.
- **L'auteur `automation:<règle>`** pour l'audit et les liens créés par une règle.

## Règles prévues

- Une règle ne fait jamais d'action **sortante** (mail, paiement, écriture dans une app) sans validation d'Alex : elle crée une proposition.
- Une règle est idempotente (un événement peut être relu après une panne).
- Exception déjà livrée hors moteur : « Santé du système » (`src/lib/system/health.ts`), qui doit fonctionner même si le moteur est en panne.
