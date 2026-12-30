# Importer depuis Notion (tâches, habitudes, notes, Homestead et inventaire)

Quand : une fois au démarrage du lot 1 (tâches), une fois au lot 5 (habitudes), une fois au lot 7 (notes, citations, Homestead), une fois au lot 11 (catalogue, équipements et lieux du Homestead), puis autant de fois que voulu (l'import est **rejouable** : il n'ajoute que les nouveautés, ne modifie ni ne supprime rien dans SYLAS, et ne touche jamais à Notion). Décisions : [ADR 0016](../decisions/0016-import-notion.md), [ADR 0029](../decisions/0029-journal-et-habitudes.md) pour les habitudes, [ADR 0032](../decisions/0032-notes-blocs-et-recherche-locale.md) et [ADR 0033](../decisions/0033-homestead.md) pour les notes et le Homestead, [ADR 0038](../decisions/0038-trouvailles-du-homestead.md) pour les trouvailles.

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
| Base « Notes » (lot 7)                          | `--notes`        |
| Base « Resources » (lot 7)                      | `--ressources`   |
| Base des citations (lot 7)                      | `--citations`    |
| Base « Rooms - Homestead » (lot 7)              | `--espaces`      |
| Base « Catégories élément » (lot 7)             | `--elements`     |
| Base « Plantes et arbre » (lot 7)               | `--plantes`      |
| Base « Library » ou « My Library » (lot 8)      | `--bibliotheque` |
| Base « Wishlist » (lot 8)                       | `--wishlist`     |
| Page « Projet Homestead » (lot 11)              | `--catalogue`    |
| Base « Éléments - Homestead » (lot 11)          | `--equipements`  |
| Base « Recherche d'endroit » (lot 11)           | `--lieux`        |
| Base « Destinations » de la Travel Bucket List  | `--bucket-list`  |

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

## Notes, citations et Homestead (lot 7)

Choix d'Alex : **Resources & Notes**, les **citations** (la page « Citation du jour » n'est qu'un affichage : c'est la base des citations qui s'importe), et le **Homestead** (Rooms, Catégories élément, Plantes et arbre). Partager ces bases avec l'intégration `SYLAS import` (Connexions) si elles ne sont pas sous « Second Brain ».

```sh
docker compose run --rm -v "$PWD/secrets/notion_token:/run/secrets/notion_token:ro" \
  -e NOTION_TOKEN_FILE=/run/secrets/notion_token worker \
  npm run import:notion -- --notes <id> --ressources <id> --citations <id> \
    --espaces <id> --elements <id> --plantes <id> --details
```

Ce que l'essai annonce :

- le nombre de notes, citations, espaces, éléments et plantes trouvés ;
- les **blocs sans équivalent** (images, fichiers, sous-pages, bases intégrées) : ils restent dans Notion ;
- les **valeurs inconnues** (« Zone : Serre ») : une option d'une liste de Notion que SYLAS ne connaît pas. Elle est laissée vide ; la compléter à la main dans SYLAS après l'import (ou ajouter la valeur dans le code si elle doit exister).

Relancer avec `--appliquer`. Une note garde son contenu (titres, listes, cases, citations, code, en texte simple), son étiquette (Notes) ou son type (Resources) comme catégorie, et le statut « Pinned » l'épingle ; le lien d'une ressource est placé en tête. Les relations Catégories → Rooms et Plantes → Espace deviennent les espaces des éléments et des plantes. Les mois de semis, plantation et récolte, l'exposition, le sol, les résistances, la toxicité et les usages sont repris.

Rejouer l'import n'ajoute que les nouvelles pages : ce qui a déjà été importé n'est ni recréé ni modifié, même si Notion a changé entre-temps.

## Bibliothèque et wishlist (lot 8)

Choix d'Alex : **Library** et **Wishlist**. La base « Library » contient plusieurs sources de données (livres, auteurs, genres, notes) : SYLAS ne lit que celle des livres (celle qui a un état et des auteurs, des pages ou un format) ; les auteurs et les genres reliés sont lus par leur titre. La base « My Library », plus simple (listes au lieu de relations), se lit de la même façon avec la même option. Partager ces bases avec l'intégration `SYLAS import` si besoin.

```sh
docker compose run --rm -v "$PWD/secrets/notion_token:/run/secrets/notion_token:ro" \
  -e NOTION_TOKEN_FILE=/run/secrets/notion_token worker \
  npm run import:notion -- --bibliotheque <id> --wishlist <id> --details
```

L'essai annonce le nombre de livres et d'envies, et les **valeurs inconnues** (un état de lecture, un format ou une priorité que SYLAS ne connaît pas) : l'état devient « à lire » (ou « lu » si une date de lecture existe), le format « papier », la priorité « moyenne ». Relancer avec `--appliquer`.

Ce qui est repris : titre, auteurs, état (« Want to read » → à lire, « Wishlist » → wishlist, « Currently reading » / « Reading » → en cours, « Read » / « Finished » → lu), format, note (étoiles), pages, année de parution, dates de lecture (ou l'année de fin, posée au 31 décembre), genres (dans les notes). Pour la wishlist : nom, description, prix, priorité (les cinq d'Alex, chacune la sienne depuis le 30/12/2026), catégories (toutes celles reliées), lien. Une envie importée avant le 30/12/2026 et jamais retouchée dans SYLAS est remise à ce format quand l'import est rejoué. **Les images de Notion ne sont pas reprises** (leurs adresses expirent) : scanner le livre dans SYLAS lui donne sa couverture. Un livre importé n'a pas d'ISBN ; le scanner ensuite crée un second livre (l'ISBN n'est pas connu de la fiche importée) : dans ce cas, ajouter l'ISBN à la fiche importée plutôt que scanner.

## Travel Bucket List (lot 16, suite)

Choix d'Alex du 16 décembre : les **destinations et leurs détails**. La base est « Destinations », dans la page « Travel Bucket List » (Voyages). La partager avec l'intégration `SYLAS import` si besoin.

```sh
docker compose run --rm -v "$PWD/secrets/notion_token:/run/secrets/notion_token:ro" \
  -e NOTION_TOKEN_FILE=/run/secrets/notion_token worker \
  npm run import:notion -- --bucket-list <id> --details
```

Une destination devient une ligne de la bucket list (Hall of Fame › Bucket list), avec :

- son statut (« Want to go » → envie, « In Planning » → en préparation, « Visited » → vécue, **cochée sans date**) ;
- continent, type, budget, saison, durée, nuits, favori, réservé et « (Planned) Time ».

L'essai liste les valeurs que SYLAS ne connaît pas : elles sont laissées de côté, jamais inventées. Relancer avec `--appliquer`. Une destination cochée « Visited » ne devient pas un trophée : Notion ne dit pas quand.

## Catalogue, équipements et lieux du Homestead (lot 11)

Choix d'Alex : **tout le reste du Homestead** ([ADR 0038](../decisions/0038-trouvailles-du-homestead.md)). Trois sources, à partager avec l'intégration `SYLAS import` si besoin :

- `--catalogue` : la **page** « Projet Homestead » (pas une base). SYLAS lit ses sections : le catalogue par thème (énergie, eau, jardin… ; un sous-titre devient le « rayon »), la boîte à idées et « Design & Inspiration » (des idées), les outils et ressources (des liens utiles), le guide esthétique et les idées de vente (deux notes) ;
- `--equipements` : la base « Éléments - Homestead » (équipements repérés, rattachés à leur catégorie, c'est-à-dire aux éléments importés au lot 7 : importer le lot 7 d'abord) ;
- `--lieux` : la base « Recherche d'endroit » (lieux visités ou à visiter), qui va dans **Homestead › Terrains**.

```sh
docker compose run --rm -v "$PWD/secrets/notion_token:/run/secrets/notion_token:ro" \
  -e NOTION_TOKEN_FILE=/run/secrets/notion_token worker \
  npm run import:notion -- --catalogue <id> --equipements <id> --lieux <id> --details
```

L'essai annonce le nombre d'équipements, d'idées, de liens utiles, de lieux et de notes ; les **doublons fusionnés** (un même lien ou un même nom cité deux fois) ; les **blocs sans équivalent** (images, fichiers : ils restent dans Notion) et les **valeurs inconnues** (une section dont le titre ne ressemble à aucun thème, un statut ou un risque que SYLAS ne connaît pas). Une section inconnue range ses lignes dans le thème « Autres » ; les retrouver avec le filtre de thème et les reclasser. `--details` liste chaque fiche avec son thème et son rayon. Relancer avec `--appliquer`.

Ce qui est repris :

- **Catalogue** : le nom (en gras dans Notion) ou le texte de la ligne, le lien (nettoyé des paramètres de suivi), le thème et le rayon, l'état « À regarder » ; les sous-lignes qui commencent par ✅ (ou « + ») deviennent les pour, par ❌ les contre, les autres les notes.
- **Équipements** : nom, lien, statut (« À regarder », « Shortlisté » → retenu, « Pas choisi » → écarté, « Déjà utilisé » → déjà à moi), catégorie (le besoin du lot 7).
- **Lieux** : nom, pays, statut (« À visiter », « Shortlist »…), prix, surface, distance, type de lieu (isolé, hameau, village, ville) et les risques auxquels il résiste.
- Le **guide esthétique** devient une note épinglée (catégorie « Homestead ») ; les **idées de vente**, une note de catégorie « Idées business ».

Après l'import, la règle « Trouvailles du Homestead » lit l'**aperçu** (titre, image) de chaque lien importé, 25 par passage toutes les dix minutes : un catalogue de 150 liens a ses images en une heure environ. Les fiches importées sont déjà rangées : Claude ne propose rien pour elles.

Rejouer l'import n'ajoute que les nouvelles lignes (une fiche garde son identifiant Notion ; un lien déjà présent, même ajouté depuis l'iPhone, n'est pas recréé).
