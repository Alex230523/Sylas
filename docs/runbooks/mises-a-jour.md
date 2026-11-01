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

## Mettre à jour Node.js

SYLAS tourne sur Node.js 22 (fin de vie en avril 2027). Le passage à la LTS suivante est suivi dans [docs/evolutions](../evolutions/README.md) : changer `.nvmrc`, `engines` dans `package.json`, l'image du `Dockerfile` et la CI dans la même pull request, puis passer toute la recette.
