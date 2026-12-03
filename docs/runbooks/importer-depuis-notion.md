# Importer depuis Notion (tâches, habitudes)

Quand : une fois au démarrage du lot 1 (tâches), une fois au lot 5 (habitudes), puis autant de fois que voulu (l'import est **rejouable** : il n'ajoute que les nouveautés, ne modifie ni ne supprime rien dans SYLAS, et ne touche jamais à Notion). Décisions : [ADR 0016](../decisions/0016-import-notion.md), [ADR 0029](../decisions/0029-journal-et-habitudes.md) pour les habitudes.

## 1. Créer une intégration Notion en lecture seule

1. [notion.so/profile/integrations](https://www.notion.so/profile/integrations) → **Nouvelle intégration** → type **Interne**, nom `SYLAS import`, espace de travail d'Alex.
2. **Capacités** : cocher **uniquement « Lire le contenu »** (pas d'insertion, pas de mise à jour, pas de commentaires, pas d'informations sur les utilisateurs).
3. Copier le **secret d'intégration interne** (`ntn_…`) dans Bitwarden (« SYLAS — Notion import »).
4. Dans Notion, ouvrir la page **Second Brain** → `•••` → **Connexions** → ajouter `SYLAS import`. Les pages filles (Task Manager, Projects & Tasks…) héritent de l'accès.

## 2. Repérer les identifiants

Dans Notion, **Copier le lien** de chaque élément ; l'identifiant est la suite de 32 caractères à la fin du lien (le script accepte aussi le lien entier) :

| Source                                          | Option du script |
| ----------------------------------------------- | ---------------- |
| Page d'accueil avec Urgent / To Do later / Lore | `--page`         |
| Base « Task Manager » (une page par projet)     | `--task-manager` |
| Base « Tasks Manager » de Projects & Tasks      | `--base-taches`  |
| Base « Habits Tracker » (lot 5)                 | `--habitudes`    |

## 3. Essai (rien n'est écrit)

Sur le NAS, dans `deploy/` :

```sh
# Le secret passe par un fichier temporaire, jamais par l'historique du terminal.
read -rs NOTION_SECRET && printf '%s' "$NOTION_SECRET" > secrets/notion_token && unset NOTION_SECRET
docker compose run --rm -v "$PWD/secrets/notion_token:/run/secrets/notion_token:ro" \
  -e NOTION_TOKEN_FILE=/run/secrets/notion_token worker \
  npm run import:notion -- --page <id> --task-manager <id> --base-taches <id> --details
```

Le rapport donne le nombre de projets, de tâches et d'objectifs « Lore » trouvés, et ce qui reste dans Notion (cases cochées ou vides, puces, paragraphes). Avec `--details`, la liste complète s'affiche.

## 4. Importer

Relancer la même commande avec `--appliquer` (et sans `--details` si la liste est longue). Ajouter `--inclure-faites` pour importer aussi les cases déjà cochées (elles arrivent « faites »).

```text
Import terminé : 4 projet(s), 57 tâche(s), 19 objectif(s) créés ; 0 déjà présent(s), laissé(s) tels quels.
```

## 5. Vérifier et ranger

- **Tâches › Par contexte** et **Tâches › Projets** : les projets du Task Manager avec leurs rubriques ; « Urgent » en importance haute ; « To Do later » dans **Un jour peut-être**.
- Les objectifs « Lore » sont trouvables par ⌘K (leur écran arrive avec le Hall of Fame, lot 6).
- Le journal d'audit contient « imports.notion_applied » avec les nombres.
- Supprimer le fichier du secret : `rm secrets/notion_token` (garder le secret dans Bitwarden pour un prochain import), ou révoquer l'intégration dans Notion si l'import est terminé pour de bon.

## Habitudes (lot 5)

Choix d'Alex : **les habitudes seulement** ; le Daily Journal n'est pas importé, le journal repart de zéro dans SYLAS.

Le Habits Tracker attendu : une page par jour (une propriété date, ou une date AAAA-MM-JJ dans le titre) et **une case à cocher par habitude**. Chaque case devient une habitude de SYLAS (quotidienne, sans règle) ; chaque case cochée, une coche de ce jour-là. Une case vide n'importe rien (oubli ou pas fait : on ne sait pas), et une coche déjà posée dans SYLAS n'est jamais écrasée.

```sh
docker compose run --rm -v "$PWD/secrets/notion_token:/run/secrets/notion_token:ro" \
  -e NOTION_TOKEN_FILE=/run/secrets/notion_token worker \
  npm run import:notion -- --habitudes <id de la base> --details
```

L'essai liste chaque habitude avec son nombre de jours cochés et sa période ; relancer avec `--appliquer` pour importer. Ensuite, dans **Journal › Habitudes** : régler la fréquence (certains jours, un nombre de fois par semaine) et, si utile, une règle pour qu'elle se coche seule (séance de sport, nuit, pas, pleine conscience). Une habitude importée garde la mention « importée de Notion » ; rejouer l'import n'ajoute que les nouveaux jours.
