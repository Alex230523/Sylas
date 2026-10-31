# Contribuer à SYLAS

## La méthode (reprise de Powerchair Manager)

1. **Cahier des charges** vivant, un fichier par module : [docs/cahier-des-charges](docs/cahier-des-charges/README.md).
2. **Lots** : un lot = une branche `lot-XX-sujet` = une pull request. Un lot ne démarre qu'une fois le précédent validé par sa recette.
3. **Recette** : la CI passe, puis Alex vérifie la liste de [docs/recette/VERIFICATION-XX.md](docs/recette/README.md) sur le NAS et l'iPhone. La pull request est fusionnée seulement après.
4. **Évolutions** : un changement hors lot a sa fiche datée dans [docs/evolutions](docs/evolutions/README.md).
5. **Décisions** : un choix structurant a sa fiche ADR dans [docs/decisions](docs/decisions/README.md), pour savoir dans dix ans pourquoi.

## Avant chaque commit

```bash
npm run check              # lint + mise en forme + types + tests unitaires (npm run format corrige la mise en forme)
npm run test:integration   # base PostgreSQL locale requise (npm run db:local)
npm run test:e2e           # si l'interface ou l'authentification change
```

Messages de commit en français, à l'impératif présent, avec le périmètre : `socle : ajoute la recherche sans accents`. Un commit = un sujet cohérent.

## Définition de « terminé »

- Les trois commandes ci-dessus passent ; la CI est verte.
- Tout comportement nouveau a son test : unitaire (fonction pure), intégration (base), bout en bout (parcours).
- La documentation est à jour **dans la même pull request** : README du dossier, cahier des charges, runbook, ADR.
- Aucun secret, aucune donnée personnelle réelle (exemples fictifs, domaines `example.test`).
- Accessibilité : axe sans violation WCAG 2.2 AA sur les pages touchées.

## Recettes de code courantes

### Ajouter une migration

```bash
npm run db:new sujet_en_minuscules   # crée db/migrations/NNNN_sujet_en_minuscules.sql
npm run db:migrate && npm run db:status
```

Jamais de modification d'une migration déjà appliquée (le migrateur refuse) : on corrige avec une nouvelle. Le fichier commence par un commentaire qui dit ce qu'il fait et pourquoi. Voir [db/README.md](db/README.md).

### Ajouter un type d'élément, une relation, un événement, une action d'audit

Ce sont des catalogues en TypeScript, testés par `tests/unit/catalogs.test.ts` :

- type d'élément : `src/lib/items/kinds.ts` ;
- relation entre éléments : `src/lib/items/relations.ts` (libellé dans les deux sens) ;
- événement : `src/lib/events/catalog.ts` (nom `domaine.verbe_au_passe`, schéma Zod, libellé) ;
- action d'audit : `src/lib/audit/audit.ts`.

Ne jamais changer le sens d'un événement existant : en créer un nouveau.

### Ajouter un module métier

Lire [src/domains/README.md](src/domains/README.md) : un module est un contrat (README, tables, événements émis et écoutés, écrans, tests, interrupteur dans `src/lib/modules/registry.ts`). Ajouter un module ne touche pas aux autres.

### Ajouter un connecteur

Lire [src/connectors/README.md](src/connectors/README.md) : une définition (`ConnectorDefinition`), des secrets chiffrés, une synchronisation idempotente, des tests avec un faux serveur.

## Dépendances

Versions exactes (`npm install --save-exact`), `package-lock.json` commité, `npm ci` partout. Toute nouvelle dépendance est justifiée dans la pull request (taille, maintenance, alternative sans dépendance). Dependabot propose les mises à jour chaque semaine ([docs/runbooks/mises-a-jour.md](docs/runbooks/mises-a-jour.md)).
