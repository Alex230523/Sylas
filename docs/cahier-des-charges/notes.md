# Notes

| Lot | Difficulté | Urgence | État    | Identifiant |
| --- | ---------- | ------- | ------- | ----------- |
| 7   | 4/5        | 3/5     | À venir | `notes`     |

Un éditeur à blocs où chaque note peut pointer vers n'importe quel élément de SYLAS.

## Fonctionnalités

- Éditeur à blocs type Notion.
- [[liens]] vers n'importe quel élément, rétroliens.
- Catégories et modèles.
- Notes de réunion créées depuis l'agenda.
- Mémo vocal transcrit.
- Recherche par le sens (pgvector).

## Données et connecteurs

Import Notion (Resources & Notes, Citation du jour).

## Automatisations

| Automatisation          | Déclencheur → résultat                                                                             | Lot |
| ----------------------- | -------------------------------------------------------------------------------------------------- | --- |
| Compte rendu de réunion | Mémo vocal après une réunion → transcription, compte rendu et tâches extraites, liés à l'événement | 7   |

## Éléments

Types inscrits dans la table `items` (catalogue `src/lib/items/kinds.ts`) : `note` (Note).

## Liens avec les autres modules

Tous les modules (par les liens universels), Agenda, Tâches.

## Notes

Les [[liens]] s'appuieront directement sur `item_links` ; la recherche par le sens ajoutera un index pgvector à `items` (l'image PostgreSQL l'inclut déjà).

## Contrat du module (à compléter au début de son lot)

Tables, événements émis et écoutés, écrans, connecteurs, tests et critères de recette — voir [src/domains/README.md](../../src/domains/README.md).
