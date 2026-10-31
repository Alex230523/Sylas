# Centre d'automatisations

| Lot | Difficulté | Urgence | État    | Identifiant       |
| --- | ---------- | ------- | ------- | ----------------- |
| 2   | 3/5        | 4/5     | À venir | `automatisations` |

Toutes les automatisations du plan (38) deviennent des règles « quand… alors… » visibles et maîtrisées.

## Fonctionnalités

- Règles « quand… alors… » avec interrupteur.
- Journal d'exécution par règle.
- Bouton « tester ».
- n8n en option pour les branchements ponctuels.

## Données et connecteurs

Journal d'événements du socle (consommateurs à curseur, sans trou).

## Liens avec les autres modules

Tous les modules, par leurs événements.

## Notes

Le socle fournit déjà la lecture du journal dans l'ordre et sans trou (`src/lib/events/consume.ts`) : le moteur de règles du lot 2 sera un consommateur de plus.

## Contrat du module (à compléter au début de son lot)

Tables, événements émis et écoutés, écrans, connecteurs, tests et critères de recette — voir [src/domains/README.md](../../src/domains/README.md).
