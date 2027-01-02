# Mises à jour et rituel mensuel

## Rituel mensuel (30 minutes, premier week-end du mois)

1. **Santé** : Réglages › Système — tout est vert ? Sinon, commencer par là.
2. **Sauvegardes** : le test de restauration automatique du 1er a réussi (Réglages › Système, ou `docker compose logs backup`).
3. **Dépendances** : sur GitHub, fusionner les pull requests de Dependabot dont la CI est verte. Lire les notes de version des mises à jour majeures (Next.js, Better Auth, PostgreSQL, Tailscale, Caddy, Paperless-ngx, Immich, MapLibre) avant de fusionner.
4. **Déployer** sur le NAS (section suivante).
5. **NAS** : mises à jour d'UGOS Pro, état des disques (SMART), onduleur.
6. **Connecteurs** (à partir du lot 1) : centre des connecteurs, consentements qui expirent.
7. **Backlog** : noter les idées et irritants (le backlog de SYLAS vivra dans SYLAS).
8. **Chaque trimestre** en plus : restauration complète sur une machine vierge ([tester-la-restauration.md](tester-la-restauration.md)).

## Déployer une nouvelle version

Rien ne se met à jour tout seul : fusionner une pull request sur GitHub ne change pas la machine de SYLAS. C'est voulu, pour qu'une fusion ratée ne s'installe pas pendant la nuit. Après les fusions, sur le Mac, le serveur ou le NAS :

```bash
~/SYLAS/app/deploy/mettre-a-jour.sh     # sur le NAS : /volume1/sylas/app/deploy/mettre-a-jour.sh
```

Le script (`deploy/mettre-a-jour.sh`) s'arrête avant de toucher à quoi que ce soit si Docker ne répond pas, s'il reste moins de 10 Go libres, s'il n'est pas sur `main`, si le code a été modifié sur la machine (fichier suivi modifié, ou fichier non suivi que `main` apporte aussi), ou si une migration existante change entre la version installée et `main` ([ADR 0054](../decisions/0054-noms-de-migrations-horodates.md)). Sinon, il montre les commits et les migrations nouvelles, **demande confirmation** (`--oui` pour s'en passer), sauvegarde la base (`deploy/data/backups/local/avant-mise-a-jour-<version>-<date>.dump`, relu par `pg_restore --list`), avance `main`, reconstruit, redémarre et vérifie le code de sortie des migrations. Chaque passage s'inscrit dans `deploy/data/deploiements.log`. Déjà à jour : il ne fait rien (`--forcer` pour reconstruire quand même). Si la relève des messages du Mac a changé, il rappelle la commande `agent.py update`.

Il ne supprime, n'écrase et ne met de côté **aucune** modification locale : c'est une décision d'Alex (section suivante).

### Le code a été modifié sur la machine

1. Garder une copie datée, hors du dépôt, sans rien changer :

   ```bash
   ~/Sylas/app/deploy/mettre-a-jour.sh --sauver-copie-locale
   ```

   Elle va dans `~/Sylas/copies-locales/<date>/` : `modifications.patch` (fichiers suivis), `non-suivis.tar` et sa liste, l'état et la version. Jamais `deploy/data`, `deploy/secrets`, `deploy/.env` ni les sauvegardes.

2. Vérifier que ce travail est bien sur `main` (une pull request fusionnée, ou le dire à l'agent qui l'a fait). **Si ce n'est pas le cas, s'arrêter ici.**
3. Seulement alors, réaligner le code — ces deux commandes effacent les modifications locales, d'où la copie :

   ```bash
   cd ~/Sylas/app
   git checkout -- .
   xargs -0 rm -f -- < ~/Sylas/copies-locales/<date>/non-suivis.liste
   ```

4. Relancer `mettre-a-jour.sh`. Pour revenir en arrière : `git apply ~/Sylas/copies-locales/<date>/modifications.patch` et `tar -xf ~/Sylas/copies-locales/<date>/non-suivis.tar`.

### Revenir à la version d'avant

Le script l'affiche à la fin, avec les vraies valeurs. Les images de la version précédente restent sur la machine (elles portent son numéro) : `cd ~/Sylas/app/deploy && SYLAS_VERSION=<avant> docker compose up -d --no-build`. Une migration déjà appliquée ne se défait pas, mais l'ancienne version ignore celles qu'elle ne connaît pas (ADR 0054) ; pour revenir aussi à la base d'avant, restaurer le dump `avant-mise-a-jour-…` ([restaurer.md](restaurer.md)). Ne jamais déployer la copie de travail de Codex `~/Sylas-fusion-54bf989` : elle renommerait les migrations Messages de la production.

Pour vérifier ensuite ce qui tourne vraiment (images, worker, migrations, service worker), sans rien changer : `~/SYLAS/app/deploy/diagnostic-version.sh` ([verifier-la-version](verifier-la-version.md)).

Les mêmes étapes, à la main :

```bash
cd /volume1/sylas/app
git pull
cd deploy
export SYLAS_VERSION="$(git describe --always)"
docker compose pull                 # images tierces épinglées (Tailscale, Caddy, PostgreSQL…)
docker compose build                # images de SYLAS
docker compose up -d                # migrate s'exécute, puis web et worker redémarrent
docker compose ps
docker compose logs --tail=50 migrate web worker
```

- Les migrations s'appliquent seules (service `migrate`) ; web et worker ne démarrent que si elles réussissent.
- Paperless-ngx (lot 3) suit avec `COMPOSE_PROFILES=documents` dans `.env` ; il applique lui-même les migrations de sa base au démarrage. Lire ses notes de version avant de fusionner sa mise à jour.
- Immich (lot 6) suit avec `photos` dans `COMPOSE_PROFILES`. Dependabot regroupe ses images (groupe `immich`) : serveur et machine learning à la même version, base selon le `docker-compose.yml` de cette version d'Immich. Immich casse parfois entre deux versions : lire ses notes de version avant de fusionner, et vérifier après coup qu'une fiche de voyage montre ses photos ([installer-immich.md](installer-immich.md#mettre-immich-à-jour)). De la version 3 à la 4 : [immich-version-4.md](immich-version-4.md), **avant** de déployer.
- Avant une mise à jour majeure de PostgreSQL (19…), suivre une procédure dédiée (dump puis restauration) : une nouvelle version majeure ne relit pas les fichiers de l'ancienne.
- En cas de problème : `git checkout <version précédente>` puis rebâtir. Une migration déjà appliquée ne se défait pas : restaurer la sauvegarde de la nuit si nécessaire ([restaurer.md](restaurer.md)).

## Versions épinglées

Toutes les images tierces ont une version précise (`deploy/compose.yaml`, `Dockerfile`, `deploy/backup/Dockerfile`). Dependabot propose chaque mois les nouvelles versions (`.github/dependabot.yml`) ; la CI (workflow « Déploiement ») construit et teste la pile avant fusion.

### Mises à jour à fusionner ensemble

**PostgreSQL + pgvector** apparaît à quatre endroits : `compose.yaml` (poste de dev), `deploy/compose.yaml` (NAS), `deploy/backup/Dockerfile` (sauvegarde) et `.github/workflows/ci.yml` (services de la CI, que Dependabot ne met pas à jour). Ils doivent porter **la même version** : en décembre 2026, une base en 0.8.7 sauvegardée par une image en 0.8.6 donnait un dump impossible à restaurer (`unrecognized parameter "pg_attver"`), ce que le test de restauration de la CI a heureusement attrapé.

Dependabot ouvre une pull request pour les fichiers compose (groupe `postgres`) et une autre pour l'image de sauvegarde : les reprendre dans **une seule** pull request de maintenance, avec la CI. Le test `tests/unit/deploy-images.test.ts` échoue tant que les quatre ne sont pas alignés.

**Et la base elle-même.** Une nouvelle image apporte la bibliothèque de pgvector, pas le schéma de l'extension dans une base qui existe déjà. Le migrateur s'en charge à chaque déploiement : après les migrations, il passe `ALTER EXTENSION … UPDATE` pour `vector`, `pg_trgm` et `unaccent` quand la base est en retard (`updateExtensions`, `src/lib/db/migrations.ts`), et l'écrit dans le journal du service `migrate` (« Extension vector : 0.8.7 → 1.0.0 »). Rien à faire à la main.

Dans la pull request de maintenance, mettre aussi `PREVIOUS_DB_IMAGE` (`.github/workflows/deploiement.yml`, contrôle « Mise à jour d'une base existante ») sur l'image qu'on quitte : la CI crée une base avec elle, la rouvre avec la nouvelle, lance le migrateur et vérifie que l'index des notes sert toujours. Ce qui se passera sur le Mac, essayé avant.

**pgvector 1.0 (décembre 2026)** change deux comportements par défaut ([notes de mise à jour](https://pgxn.org/dist/vector/1.0.0/)) : les index HNSW font des parcours itératifs (une recherche filtrée trouve davantage de résultats ; une requête qui filtre sur la distance peut ralentir — SYLAS n'en a pas), et les index IVFFlat sondent `sqrt(lists)` listes (SYLAS n'en a pas).

### Failles signalées par `npm audit`

`npm audit` doit répondre « found 0 vulnerabilities ». Une faille dans une dépendance directe se règle par sa mise à jour ; une faille dans une dépendance de dépendance, d'abord par `npm audit fix` (sans `--force`), qui reste dans les versions permises.

Quand aucune version permise n'est corrigée, un remplacement forcé (`overrides` de `package.json`) impose la version corrigée à ce seul paquet. Il y en a un depuis le 16/12/2026 :

| Remplacement                    | Pourquoi                                                                                                                                                                                                                                                            | À retirer quand                                                                       |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| `migrate` → `minimatch@11.0.13` | `@actual-app/sync-server` (serveur Actual des tests, outil de développement) dépend de `migrate`, qui demande `minimatch` 9 : deux failles moyennes (GHSA-g3hv-75wg-m249, GHSA-c859-jr93-m5j4), corrigées en 11.0.8. `migrate` n'en utilise que `filter`, inchangé. | une version de `@actual-app/sync-server` ou de `migrate` demande `minimatch` ≥ 11.0.8 |

Après avoir retiré un remplacement : `npm install`, puis `npm audit`, puis la recette complète.

### Quand la CI ne démarre pas

Message « The job was not started because recent account payments have failed or your spending limit needs to be increased » : ce n'est pas le code, c'est le quota de minutes GitHub Actions du compte (dépôt privé, environ 2 000 minutes par mois sur le plan gratuit). Régler le paiement ou le plafond dans GitHub › Settings › Billing and plans, ou attendre le début du cycle de facturation suivant, puis relancer la CI (« Re-run all jobs »). En attendant, la recette locale (`npm run check`, `npm run test:integration`, `npm run test:e2e`) fait les mêmes contrôles.

Depuis le 16/12/2026, le dépôt est **public** : les minutes de GitHub Actions sont gratuites et ce message ne devrait plus apparaître. Les contrôles restent filtrés, pour des retours plus rapides :

- **CI** (`ci.yml`) : sur une pull request ou une fusion qui touche au code (pas la documentation seule), et chaque lundi sur `main`.
- **Déploiement** (`deploiement.yml`, images Docker, sauvegarde et restauration, le plus long) : seulement quand on touche `deploy/`, le `Dockerfile`, les migrations, `scripts/` ou les dépendances ; chaque lundi sur `main` ; et à la demande (onglet Actions › Déploiement › « Run workflow »).
- **Dependabot** : une fois par mois, pour les dépendances npm aussi.

Si le dépôt redevient privé : retirer le déclencheur `push` des deux workflows divise à peu près par deux les minutes consommées.

## Versions majeures reportées

Certaines versions majeures sont écartées dans `.github/dependabot.yml` (bloc `ignore`), pour une raison précise. Chaque ligne dit quand lever le report : retirer alors la règle, et Dependabot reproposera la mise à jour.

| Paquet                | Version écartée | Pourquoi (1er novembre 2026)                                                                                                                                                 | Quand la reprendre                                                                     |
| --------------------- | --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| `@types/node`         | 23 et plus      | Les types doivent décrire le Node.js qui tourne (22) ; des types plus récents laisseraient écrire du code qui plante sur le NAS.                                             | Avec le passage à la LTS suivante (section ci-dessous), dans la même pull request.     |
| `typescript`          | 7               | La CI échoue au lint : typescript-eslint, utilisé par eslint-config-next, n'accepte que TypeScript < 6.1.                                                                    | Quand une version de typescript-eslint (et d'eslint-config-next) accepte TypeScript 7. |
| `eslint`              | 10              | La CI passe, mais trois plugins d'eslint-config-next (import, jsx-a11y, react) ne déclarent pas ESLint 10 : npm les installe de force, sans garantie qu'ils restent fiables. | Quand eslint-config-next déclare ESLint 10.                                            |
| `node` (image Docker) | 23 et plus      | Changer de version majeure de Node.js est un chantier à part.                                                                                                                | Avec le passage à la LTS suivante (section ci-dessous).                                |

## Mettre à jour Node.js

SYLAS tourne sur Node.js 22 (fin de vie en avril 2027). Le passage à la LTS suivante est suivi dans [docs/evolutions](../evolutions/README.md) : changer `.nvmrc`, `engines` dans `package.json`, l'image du `Dockerfile` et la CI dans la même pull request, puis passer toute la recette.
