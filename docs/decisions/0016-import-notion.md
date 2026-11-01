# 0016 — Import Notion par l'API, en lecture seule et rejouable

- **Date** : 2026-11-01
- **Statut** : Acceptée
- **Lot** : 01

## Contexte

Les tâches d'Alex vivent dans Notion : la base « Task Manager » (une page par projet, les tâches en cases à cocher sous des titres de section), la base structurée « Tasks Manager » de Projects & Tasks (statut, priorité, échéance, projet), et les colonnes « Urgent », « To Do later » et « Lore » de sa page d'accueil. Au démarrage du lot, Alex a choisi l'import **par l'API Notion**, avec un script rejouable.

## Décision

- Script `npm run import:notion` (`scripts/import-notion.ts`), en deux temps : **lecture** de Notion (intégration interne aux droits de lecture seule, version d'API épinglée `2026-03-11`) puis **écriture** dans SYLAS en **une transaction** (tout ou rien). Sans `--appliquer`, c'est un essai qui montre ce qui serait importé.
- Correspondance :
  - page du Task Manager → projet (contexte reconnu par son nom : « 🐅 Tigerstorm » → Tigerstorm), sous-pages → sous-projets ;
  - case à cocher → tâche, case dans une case → sous-tâche ; titre de section « Urgent » → importance haute, « To Do later » / « Later » → « un jour peut-être », autre titre → rubrique de la tâche ;
  - base structurée : statut, priorité, échéance (date et heure) et projet relié ;
  - liste « Lore » → objectifs (élément `goal`, liste `lore`) pour le futur module Hall of Fame ;
  - cases cochées, cases vides, puces et paragraphes ne sont pas importés (comptés dans le rapport).
- **Rejouable** : chaque élément garde son identifiant Notion (`items.source = 'notion'`, `external_id`). Au rejeu, ce qui existe déjà — même modifié ou archivé dans SYLAS — n'est ni recréé ni modifié ; seules les nouveautés arrivent.
- Le jeton Notion est un secret (`NOTION_TOKEN` ou `NOTION_TOKEN_FILE`), jamais écrit en base ni dans un message. Aucun contenu Notion n'est copié dans le dépôt : les tests utilisent des exemples fictifs qui imitent la structure.

## Conséquences

- Alex peut importer, regarder, puis réimporter plus tard ce qu'il a ajouté dans Notion entre-temps, sans doublon ni écrasement.
- Notion n'est jamais modifié par SYLAS.
- Une tâche supprimée dans Notion après l'import reste dans SYLAS (l'import ne supprime rien).

## Alternatives écartées

- **Export Markdown/CSV manuel** : perd la structure (sections, sous-tâches, relations) et n'est pas rejouable proprement.
- **Synchronisation continue Notion ↔ SYLAS** : SYLAS devient la source de vérité des tâches ; garder deux outils synchronisés doublerait les conflits sans bénéfice.
- **Bibliothèque officielle @notionhq/client** : trois routes en lecture suffisent ; un petit client sans dépendance reste lisible et épinglé sur une version d'API.
