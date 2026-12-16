# 0045 — Une couche d'actions, seule porte vers les données

- **Date** : 2026-12-15
- **Statut** : Acceptée ; mise en œuvre commencée au lot 15 (Tâches, entretien du sport, fenêtres de projet), les autres modules suivent
- **Lot** : 13 (décision), 15 (mise en œuvre)
- **Complète** : [0002](0002-coeur-independant.md)

## Contexte

Aujourd'hui, chaque route API appelle le cœur directement et l'assistant a ses propres outils. Les proches (lot 16) et les agents (lot 17) demandent que la même règle d'autorisation s'applique partout, écrite une fois (Masterplan 2.0, §4).

## Décision

Toute écriture passe par une « action » : un nom, un schéma Zod, une règle d'autorisation (qui, sur quel espace, avec quelle autonomie), l'événement et l'audit, dans une transaction. Les routes, Siri, l'assistant, les agents et le worker l'appellent ; aucun ne touche les tables autrement. Une règle ESLint le vérifie.

## Conséquences

- Migration par module, l'ancienne route restant jusqu'à la bascule.
- Les tests d'autorisation se font une fois par action, pas par porte.

## Alternatives écartées

- **Des contrôles dans chaque route** : c'est la situation actuelle, et elle ne tient pas avec plusieurs utilisateurs et des agents.
- **Des microservices** : complexité sans bénéfice pour un seul foyer (Masterplan 2.0, §4).
