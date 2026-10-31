# 0007 — Secrets hors de Git, chiffrement des champs sensibles

- **Date** : 2026-10-31
- **Statut** : Acceptée
- **Lot** : 00

## Contexte

Le NAS est chez Alex et sa famille y a accès physiquement. UGOS Pro chiffre les dossiers partagés, pas le volume entier. Un dump de la base ou une sauvegarde mal protégée ne doit pas exposer les jetons d'accès des connecteurs, la santé ou les papiers d'identité.

## Décision

**Secrets**

- Jamais dans Git (`.gitignore` : `.env*` sauf `.env.example`, `deploy/.env`, `deploy/secrets/`).
- En développement : `.env.local`. Sur le NAS : un fichier par secret dans `deploy/secrets` (dossier 700), monté par Docker dans `/run/secrets`, lu via la convention `NOM_FILE` (`src/lib/env.ts`).
- Générés par `npm run keys:generate` ; une copie de chacun dans Bitwarden (sans elle, une sauvegarde ne se restaure pas entièrement).
- `BETTER_AUTH_SECRET` ne change jamais après l'installation (il chiffre le secret TOTP).

**Chiffrement des champs sensibles** (`src/lib/crypto/field-encryption.ts`)

- AES-256-GCM, IV aléatoire de 12 octets, format texte `v1.<idClé>.<iv>.<tag>.<chiffré>`.
- **Trousseau** `SYLAS_ENCRYPTION_KEYS=id:clé[,ancienne…]` : la première clé chiffre, les autres déchiffrent ; `needsReencryption` repère les chiffrés à migrer après une rotation.
- **Contexte (AAD)** lié à l'emplacement (`connector:<id>:secrets`) : un chiffré copié ailleurs ne se déchiffre pas.
- Au lot 00 : secrets des connecteurs. Lots suivants : santé, papiers d'identité, tout champ jugé sensible.

## Conséquences

- Un dump ou une sauvegarde sans la clé ne révèle aucun jeton ni donnée de santé.
- Perdre `SYLAS_ENCRYPTION_KEYS` rend ces champs illisibles : la clé est dans Bitwarden, jamais dans la sauvegarde restic.
- Les champs chiffrés ne sont pas cherchables : on n'y met que ce qui n'a pas besoin de l'être.

## Alternatives écartées

- `pgcrypto` dans la base : la clé transiterait dans les requêtes et les journaux de PostgreSQL.
- Coffre externe (Vault) : un service de plus à sauvegarder et à déverrouiller après chaque redémarrage.
- Chiffrer toute la base : déjà fait au niveau des dossiers du NAS ; le chiffrement applicatif vise les champs qui doivent survivre à une fuite de dump.
