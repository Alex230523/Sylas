# Sécurité

Quatre règles du plan directeur : **rien n'est exposé, tout est chiffré, chaque action est tracée, la sauvegarde hors site est testée.** Ce document dit comment le code et le déploiement les appliquent, et ce qui reste à faire par Alex.

## Ce qu'on protège, contre qui

| Menace                                               | Protection                                                                                                                |
| ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| Quelqu'un sur Internet                               | Aucun port ouvert : SYLAS n'écoute que dans le tailnet (Tailscale + Caddy, `deploy/compose.yaml`)                         |
| Un appareil volé ou un ami sur le Wi-Fi de la maison | Connexion obligatoire : passkey (Face ID) ou mot de passe **+** code TOTP ; sessions de 12 h ; alerte « nouvel appareil » |
| Un proche qui retire un disque du NAS                | Dossiers chiffrés par UGOS Pro ; champs sensibles chiffrés en plus par SYLAS (clé hors de la base)                        |
| Une sauvegarde volée                                 | restic chiffre avant l'envoi ; mot de passe du dépôt seulement dans Bitwarden et dans un secret du NAS                    |
| Un site piégé qui pousse le navigateur à agir (CSRF) | Vérification de l'en-tête `Origin` sur toute modification ; cookies `SameSite=Lax`, `HttpOnly`, `Secure`                  |
| Un script injecté (contenu de mail affiché au lot 2) | CSP stricte à nonce par requête (`src/proxy.ts`), aucun script en ligne autorisé                                          |
| Un mail piégé qui manipule l'IA (lot 2)              | L'IA qui lit du contenu externe n'a aucun outil d'action ; toute action sortante attend un clic d'Alex                    |
| Une erreur de manipulation                           | Journal d'audit en ajout seul, journal d'événements immuable, sauvegardes avec test de restauration mensuel               |

## Accès réseau

- Le NAS n'expose rien : pas de redirection de port sur la box, UPnP coupé, UGREENlink et services cloud du fabricant désactivés (à faire par Alex, [runbook d'installation](runbooks/installer-sur-le-nas.md)).
- Tailscale est la seule porte : double authentification sur le compte Tailscale, règles d'accès par appareil.
- Caddy termine HTTPS avec le certificat `*.ts.net` délivré par Tailscale (`deploy/Caddyfile`) et pose HSTS. Les en-têtes `X-Forwarded-For` reçus de l'extérieur sont remplacés : l'adresse vue par SYLAS est la vraie adresse Tailscale de l'appareil.
- La base n'est joignable que depuis le réseau Docker interne ; aucun port PostgreSQL n'est publié.
- `/api/health` est la seule route sans session : elle ne renvoie que `ok`/`stale`, jamais une donnée.

## Identité ([ADR 0008](decisions/0008-authentification.md))

- **Un seul compte humain** : l'inscription publique de Better Auth est coupée (`/sign-up/email` → 404) ; le compte se crée une fois sur `/installation` avec `SYLAS_SETUP_TOKEN` ; l'index `user_single_owner` refuse un deuxième utilisateur même en SQL direct.
- **Connexion quotidienne par passkey** (Face ID, Touch ID), découvrable et avec vérification biométrique exigée.
- **Secours : mot de passe toujours suivi du code TOTP** ou d'un des 10 codes de récupération à usage unique. Le mot de passe seul n'ouvre aucune session.
- Le cockpit ne s'ouvre qu'avec **passkey ET TOTP configurés** (`requireOwnerPage`).
- Sessions de 12 h sans activité (`SYLAS_SESSION_HOURS`), prolongées au plus tous les quarts d'heure, sans cache dans le cookie (une session fermée l'est immédiatement).
- **Connexion récente** (moins de 10 minutes) exigée pour ajouter une passkey, lister les sessions, et plus tard pour les finances, la santé, l'envoi de mail et l'export complet (`requireOwnerApi({ recentAuth: true })`).
- Limitation des tentatives en base : 5 essais par minute pour le mot de passe et les codes ; verrouillage du second facteur après 10 échecs (15 minutes).
- **Connexion inhabituelle** : une session ouverte depuis une adresse jamais vue envoie une alerte sur l'iPhone (`src/lib/auth/sign-in-alerts.ts`).
- **Accès d'urgence** : uniquement depuis la console du NAS (`npm run owner:recovery`), tracé et signalé ([runbook](runbooks/acces-d-urgence.md)).

## Données

- **Secrets jamais dans Git** : `.env.local` en développement ; sur le NAS, un fichier par secret dans `deploy/secrets` (dossier 700), monté en lecture seule dans `/run/secrets` et lu via `NOM_FILE`. Copie de chaque secret dans Bitwarden ([runbook clés et secrets](runbooks/cles-et-secrets.md)).
- **Chiffrement des champs sensibles** ([ADR 0007](decisions/0007-secrets-et-chiffrement.md)) : AES-256-GCM, trousseau de clés avec rotation (`SYLAS_ENCRYPTION_KEYS`), contexte lié à l'emplacement (un secret chiffré pour un connecteur ne se déchiffre pas pour un autre). Au lot 00 : les secrets des connecteurs. Plus tard : santé, papiers d'identité.
- **Journal d'audit** en ajout seul : PostgreSQL refuse `UPDATE`, `DELETE` et `TRUNCATE` sur `audit_log`. On y trouve connexions, réglages, interrupteurs, synchronisations demandées, accès d'urgence ; jamais de secret.
- **Journal d'événements** immuable, sans contenu personnel dans les charges utiles.
- **Notifications push** : titre court et lien interne seulement ; l'écran verrouillé de l'iPhone les affiche.
- **Logs techniques** : JSON sur la sortie standard, clés ressemblant à un secret masquées (`src/lib/logger.ts`).
- **Portabilité** : export complet en formats ouverts prévu (zone sensible, connexion récente exigée).
- **Lot 1 — accès aux sources** :
  - iCloud : identifiant Apple + **mot de passe d'application** (jamais le mot de passe Apple), essayés avant d'être gardés, chiffrés dans le connecteur ; saisie avec connexion récente ([runbook](runbooks/connecter-apple-calendar.md)).
  - Powerchair Manager : le lien d'abonnement contient un jeton personnel ; il est traité comme un secret (chiffré, jamais affiché ni journalisé, le message d'une erreur réseau n'est pas recopié).
  - Notion : intégration interne aux droits de **lecture seule**, secret passé par `NOTION_TOKEN_FILE` le temps de l'import, jamais écrit en base ([ADR 0016](decisions/0016-import-notion.md)).
- **Écriture vers Apple Calendar** : uniquement sur une action d'Alex, avec contrôle de version (ETag) ; en cas de conflit la version d'Apple Calendar est gardée et Alex prévenu ([ADR 0014](decisions/0014-agenda-deux-sens.md)).
- **Raccourcis iOS** : un jeton de capture n'ouvre que `POST /api/capture` (ajouter une tâche « à trier »), 30 par minute ; la base n'en garde que l'empreinte SHA-256 ; révocable ([ADR 0015](decisions/0015-jetons-de-capture.md)).

## Navigateur

- CSP : `default-src 'self'`, scripts avec nonce + `strict-dynamic`, `object-src 'none'`, `frame-ancestors 'none'`, `upgrade-insecure-requests` derrière HTTPS.
- `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `Cross-Origin-Opener-Policy: same-origin`, `Permissions-Policy` restrictive (`next.config.ts`).
- Polices servies par SYLAS (aucun appel à un CDN). Le service worker ne met rien en cache.

## Sauvegardes ([ADR 0010](decisions/0010-sauvegardes.md))

Règle 3-2-1 : la base sur le NAS (RAID 1), un dump local de 7 jours, une copie chiffrée hors site (restic → Hetzner Storage Box). Test de restauration automatique chaque mois dans un PostgreSQL jetable, et restauration complète sur une machine vierge chaque trimestre ([runbook](runbooks/tester-la-restauration.md)). La santé du système alerte si une sauvegarde échoue, date de plus de 26 h, ou si aucun test n'a réussi depuis 100 jours.

## À faire par Alex (hors code)

- [ ] Compte Tailscale : double authentification, règles d'accès, appareils nommés.
- [ ] NAS : compte administrateur personnel avec double authentification, aucun compte partagé, dossiers SYLAS chiffrés, UGREENlink coupé, onduleur.
- [ ] Bitwarden : tous les secrets de `deploy/secrets`, la phrase de passe restic, les codes de récupération TOTP.
- [ ] Désigner un proche de confiance pour l'accès d'urgence ([runbook](runbooks/acces-d-urgence.md)).

## Signaler un problème

Projet personnel : tout problème de sécurité se note dans une issue **privée** du dépôt (ou directement à Alex), jamais dans un fichier public.
