# 0013 — Trois niveaux de tests, bases jetables, passkey virtuelle

- **Date** : 2026-10-31
- **Statut** : Acceptée
- **Lot** : 00

## Contexte

SYLAS sera modifié pendant des années, souvent par des agents de code. Les comportements critiques (sécurité, journal sans trou, sauvegardes) doivent être prouvés automatiquement à chaque pull request.

## Décision

- **Unitaires** (`tests/unit`, Vitest) : fonctions pures, sans base ni réseau, en quelques secondes.
- **Intégration** (`tests/integration`, Vitest) : contre un vrai **PostgreSQL 18** ; chaque fichier crée sa **base jetable** (`sylas_<sujet>_<aléa>`, UTF-8 + locale builtin), y applique les migrations du dépôt, puis la supprime. Les fichiers s'exécutent en série.
- **Bout en bout** (`tests/e2e`, Playwright) : SYLAS construit et lancé comme en production (serveur autonome), base jetable, **authentificateur WebAuthn virtuel** de Chrome à la place de Face ID, codes TOTP calculés (RFC 6238), axe pour l'accessibilité.
- **CI** (`.github/workflows/ci.yml`) : les trois niveaux, migrations appliquées deux fois, données de démo deux fois, build, audit des dépendances ; et `deploiement.yml`, qui construit les images Docker, démarre la pile, fait une sauvegarde et un test de restauration. Depuis décembre 2026, pour tenir dans le quota de minutes d'un dépôt privé, ils ne tournent que sur les pull requests concernées et chaque lundi sur `main` (détail dans [mises-a-jour.md](../runbooks/mises-a-jour.md#quand-la-ci-ne-démarre-pas)).
- Jamais de données personnelles réelles dans les tests ; domaines `example.test`.

## Conséquences

- Les tests d'intégration exigent un PostgreSQL local (`npm run db:local`) dont l'utilisateur peut créer des bases.
- Les vraies passkeys (Face ID sur l'iPhone) restent à vérifier en recette : l'authentificateur virtuel prouve le protocole, pas le matériel.

## Alternatives écartées

- Base de test partagée ou schémas aléatoires : les extensions et configurations de recherche sont par base, et un test pourrait voir les données d'un autre.
- Mocks de la base : ne prouveraient ni les contraintes, ni les triggers, ni la recherche française.
