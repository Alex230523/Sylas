# Mises à jour et rituel mensuel

## Rituel mensuel (30 minutes, premier week-end du mois)

1. **Santé** : cockpit › Système — tout est vert ? Sinon, commencer par là.
2. **Sauvegardes** : le test de restauration automatique du 1er a réussi (cockpit, ou `docker compose logs backup`).
3. **Dépendances** : sur GitHub, fusionner les pull requests de Dependabot dont la CI est verte. Lire les notes de version des mises à jour majeures (Next.js, Better Auth, PostgreSQL, Tailscale, Caddy) avant de fusionner.
4. **Déployer** sur le NAS (section suivante).
5. **NAS** : mises à jour d'UGOS Pro, état des disques (SMART), onduleur.
6. **Connecteurs** (à partir du lot 1) : centre des connecteurs, consentements qui expirent.
7. **Backlog** : noter les idées et irritants (le backlog de SYLAS vivra dans SYLAS).
8. **Chaque trimestre** en plus : restauration complète sur une machine vierge ([tester-la-restauration.md](tester-la-restauration.md)).

## Déployer une nouvelle version sur le NAS

Après la fusion d'une pull request (lot validé, mises à jour) :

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
- Avant une mise à jour majeure de PostgreSQL (19…), suivre une procédure dédiée (dump puis restauration) : une nouvelle version majeure ne relit pas les fichiers de l'ancienne.
- En cas de problème : `git checkout <version précédente>` puis rebâtir. Une migration déjà appliquée ne se défait pas : restaurer la sauvegarde de la nuit si nécessaire ([restaurer.md](restaurer.md)).

## Versions épinglées

Toutes les images tierces ont une version précise (`deploy/compose.yaml`, `Dockerfile`, `deploy/backup/Dockerfile`). Dependabot propose chaque mois les nouvelles versions (`.github/dependabot.yml`) ; la CI construit et teste la pile avant fusion.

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
