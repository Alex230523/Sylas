## Quoi et pourquoi

<!-- Le lot ou l'évolution concerné (docs/lots, docs/evolutions) et ce que cette pull request change, en quelques phrases. -->

## Vérifications

- [ ] `npm run check` (lint, types, tests unitaires)
- [ ] `npm run test:integration` (PostgreSQL 18 local)
- [ ] `npm run test:e2e` si l'interface ou l'authentification change
- [ ] Migration : nouvelle migration seulement, jamais une migration appliquée modifiée (`npm run db:status`)
- [ ] Documentation à jour : README du dossier touché, cahier des charges, runbook ou ADR si une décision change
- [ ] Aucun secret, aucune donnée personnelle réelle dans le code, les tests ou les captures

## Recette

<!-- Ce qu'Alex doit vérifier sur le NAS ou l'iPhone (docs/recette/VERIFICATION-xx.md). -->
