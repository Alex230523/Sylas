# 0008 — Authentification : propriétaire unique, passkey + TOTP

- **Date** : 2026-10-31
- **Statut** : Acceptée ; connexion récente portée à 30 minutes par [0053](0053-connexion-recente-30-minutes.md) le 2026-12-17 ; complétée par [0046](0046-membres-et-espaces-partages.md) le 2026-12-15 (membres invités, un seul propriétaire)
- **Lot** : 00

## Contexte

SYLAS contient toute la vie d'Alex. Il n'a qu'un utilisateur humain. La connexion doit être rapide au quotidien sur iPhone (Face ID) et rester possible si le téléphone est perdu. Le plan directeur reprend le MFA de Powerchair Manager.

## Décision

- **Better Auth** (1.7) avec les plugins `passkey` et `twoFactor`, configuré dans `src/lib/auth/config.ts` (sans dépendance à Next.js).
- **Propriétaire unique** : inscription publique coupée ; création du compte une seule fois par `/installation` avec `SYLAS_SETUP_TOKEN` (comparaison à temps constant) ; index unique `user_single_owner` en base (depuis le lot 16 : un seul **propriétaire**, les proches invités ont leur rôle, voir [0046](0046-membres-et-espaces-partages.md)).
- **Passkey** au quotidien : découvrable (`residentKey: required`), biométrie exigée (`userVerification: required`), identifiant de site = nom de domaine de `SYLAS_URL`.
- **Secours** : email + mot de passe (12 caractères minimum), **toujours** suivi du code TOTP ou d'un des 10 codes de récupération. Pas de réinitialisation par email.
- Le cockpit exige **passkey ET TOTP** : tant que l'un manque, seule la page Sécurité est accessible.
- Sessions de 12 h sans activité, sans cache dans le cookie ; connexion « récente » (10 min) pour les zones sensibles.
- Limitation des tentatives stockée en base ; verrouillage du second facteur après 10 échecs.
- Toute connexion est auditée ; une adresse jamais vue déclenche une alerte.
- **Accès d'urgence** seulement depuis la console du NAS (`npm run owner:recovery`) : l'accès physique au NAS et à son compte administrateur est la preuve d'identité ultime.

## Conséquences

- Changer le domaine (`SYLAS_URL`) invalide les passkeys : il faut en recréer une (runbook « changer de NAS »).
- Le schéma des tables Better Auth est figé par la migration 0002 ; `npm run db:check-auth` vérifie la conformité après chaque mise à jour.
- La route `/sign-up/email` est coupée au niveau du routeur ; l'installation appelle l'API serveur de Better Auth après ses propres contrôles.

## Alternatives écartées

- Mot de passe seul, ou TOTP seul : insuffisant pour des données de santé et de finances.
- Fournisseur d'identité externe (Google, Apple, Auth0) : dépendance à Internet et à un tiers pour entrer chez soi.
- Authentification par Tailscale seule (en-têtes d'identité) : un appareil du tailnet volé ou prêté donnerait tout.
