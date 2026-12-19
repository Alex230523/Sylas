# Contribuer à SYLAS

## La méthode (reprise de Powerchair Manager)

1. **Cahier des charges** vivant, un fichier par module : [docs/cahier-des-charges](docs/cahier-des-charges/README.md).
2. **Lots** : un lot = une branche `lot-XX-sujet` = une pull request vers `main`. Un lot ne démarre qu'une fois le précédent validé par sa recette. Plusieurs agents travaillent sur le dépôt : leurs règles communes sont dans [AGENTS.md](AGENTS.md) (« Travailler à plusieurs agents »).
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
npm run db:new sujet_en_minuscules   # crée db/migrations/AAAAMMJJHHMM_sujet_en_minuscules.sql (heure UTC)
npm run db:migrate && npm run db:status
npm run db:check -- origin/main       # rien de main modifié ou renommé, pas de doublon (la CI le refait)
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

Une application d'Alex (Prêt, Volte…) ne demande pas de connecteur : elle implémente le [contrat SYLAS](packages/contrat-sylas/README.md) et se branche depuis Réglages › Méga hub.

### Ajouter une automatisation

Lire [src/automations/README.md](src/automations/README.md) : une entrée au catalogue, un gestionnaire idempotent qui respecte l'essai à blanc, un résumé sans contenu, des tests d'intégration. Une action qui sort de SYLAS passe par une proposition validée par Alex.

### Faire appel à Claude

Lire [src/ai/README.md](src/ai/README.md) : tout appel passe par `src/ai/gateway.ts` avec un usage déclaré, un prompt versionné dans `src/ai/prompts/`, le contenu externe encadré par `untrusted()`, et jamais d'outil d'action pour une IA qui lit un contenu externe. Les tests utilisent le faux serveur `tests/support/fake-anthropic.ts`. Changer le prompt ou le modèle du tri des mails : `npm run ai:eval` d'abord ([runbook](docs/runbooks/cle-claude-et-budget.md)).

## Dépendances

Versions exactes (`npm install --save-exact`), `package-lock.json` commité, `npm ci` partout. Toute nouvelle dépendance est justifiée dans la pull request (taille, maintenance, alternative sans dépendance). Dependabot propose les mises à jour chaque semaine ([docs/runbooks/mises-a-jour.md](docs/runbooks/mises-a-jour.md)).
