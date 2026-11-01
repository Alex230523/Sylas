# Voyages et souvenirs

| Lot | Difficulté | Urgence | État    | Identifiant |
| --- | ---------- | ------- | ------- | ----------- |
| 6   | 4/5        | 2/5     | À venir | `voyages`   |

Préparer, vivre et garder chaque voyage, avec la grande carte des lieux visités.

## Fonctionnalités

- Planificateur : itinéraire, réservations, budget, checklist.
- Grande carte avec un pin par lieu visité.
- Billets et photos rattachés seuls.
- Carnet de voyage.

## Données et connecteurs

Mails de réservation, Immich (GPS des photos), finances.

## Automatisations

| Automatisation   | Déclencheur → résultat                                                                                                 | Lot |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------- | --- |
| Carnet de voyage | Fin d'un voyage → photos Immich, lieux, dépenses et billets regroupés, résumé rédigé par l'IA, pins ajoutés à la carte | 6   |
| Mode absence     | Voyage en cours → maison en mode absence, réponse automatique de mail proposée                                         | 9   |

## Éléments

Types inscrits dans la table `items` (catalogue `src/lib/items/kinds.ts`) : `trip` (Voyage), `place` (Lieu).

## Liens avec les autres modules

Mails, Agenda, Finances, Hall of Fame, Maison connectée.

## Points ouverts

- Ajouter de la RAM au NAS avant Immich (plan : au lot 6).

## Contrat du module (à compléter au début de son lot)

Tables, événements émis et écoutés, écrans, connecteurs, tests et critères de recette — voir [src/domains/README.md](../../src/domains/README.md).
