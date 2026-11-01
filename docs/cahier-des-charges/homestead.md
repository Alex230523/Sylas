# Homestead

| Lot | Difficulté | Urgence | État    | Identifiant |
| --- | ---------- | ------- | ------- | ----------- |
| 7   | 3/5        | 2/5     | À venir | `homestead` |

Le projet d'autonomie : lieux, systèmes, phases et budget.

## Fonctionnalités

- Lieux × systèmes d'autonomie (eau, énergie, nourriture, déchets) × phases × budget.
- Financement relié aux finances.
- Recherche de terrain notée sur les critères d'Alex.
- Calendrier potager.
- Dossier de transmission.

## Données et connecteurs

Import Notion (Rooms, Catégories, Plantes et Nature).

## Automatisations

| Automatisation      | Déclencheur → résultat                                                                                                                    | Lot |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- | --- |
| Annonces de terrain | Alertes mail des sites immobiliers → annonces extraites et notées sur les critères (surface, prix, isolement, accès, risques climatiques) | 7   |
| Calendrier potager  | Plantes de la base → rappels de semis, plantation et récolte                                                                              | 7   |

## Éléments

Types inscrits dans la table `items` (catalogue `src/lib/items/kinds.ts`) : `homestead_item` (Homestead).

## Liens avec les autres modules

Finances, Tâches, Agenda, Mails.

## Contrat du module (à compléter au début de son lot)

Tables, événements émis et écoutés, écrans, connecteurs, tests et critères de recette — voir [src/domains/README.md](../../src/domains/README.md).
