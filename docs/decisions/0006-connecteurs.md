# 0006 — Connecteurs : le NAS va chercher, un cadre commun

- **Date** : 2026-10-31
- **Statut** : Acceptée
- **Lot** : 00 (cadre), 1 et suivants (connecteurs réels)

## Contexte

SYLAS agrège Apple Calendar, Outlook, deux Gmail, les contacts iCloud, Paperless, Actual Budget, Enable Banking, Strava, Apple Santé, Immich, Home Assistant, Streameo et les apps du méga hub. Chaque source a ses règles (mot de passe d'application, OAuth, consentement de 180 jours…) et peut tomber en panne.

## Décision

- **Le NAS va chercher** les données à intervalle régulier ; aucune source n'écrit dans SYLAS, aucune porte n'est ouverte vers Internet. (Exception prévue : Health Auto Export envoie à SYLAS **à travers Tailscale**.)
- Chaque connecteur implémente `ConnectorDefinition` (`src/connectors/types.ts`) : réglages (Zod), secrets (Zod), intervalle par défaut, et **une** fonction `sync(context)`.
- Le **runner** (`src/connectors/runner.ts`) fait tout le reste : verrou (jamais deux synchronisations du même connecteur), suivi dans `connector_runs`, déchiffrement des secrets, **une transaction par synchronisation** (tout ou rien), curseur, état, événements, délai maximal de 5 minutes.
- `ConnectorAuthError` fait passer le connecteur « à réautoriser » ; 3 échecs d'affilée déclenchent une alerte de la santé du système ; un consentement qui expire dans moins de 14 jours aussi.
- Lecture seule par défaut. Toute écriture vers une source (lots suivants) passe par une action validée par Alex.
- Le **centre des connecteurs** montre honnêtement ce qui est codé, branché, en panne, et ce qui arrive (catalogue des 15 connecteurs prévus).
- Un connecteur enregistré reste **coupé** tant qu'Alex ne l'active pas.

## Conséquences

- Écrire un connecteur se résume à parler à la source et appeler `ctx.upsertItem` : idempotence, transaction et suivi sont garantis.
- Les secrets sont chiffrés par connecteur ([ADR 0007](0007-secrets-et-chiffrement.md)).
- Au lot 00, aucun connecteur réel n'est codé : le cadre est testé avec un faux connecteur (`tests/integration/connectors.integration.ts`). Le premier (iCloud CalDAV) arrive au lot 1.

## Alternatives écartées

- Webhooks entrants : imposeraient d'exposer SYLAS sur Internet.
- n8n comme moteur principal : pratique pour un branchement ponctuel (prévu en option au lot 2), mais logique dispersée hors du dépôt et des tests.
