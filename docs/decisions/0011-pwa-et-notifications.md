# 0011 — PWA et notifications Web Push plutôt qu'une app native

- **Date** : 2026-10-31
- **Statut** : Remplacée en partie par [0049](0049-hors-ligne-v1.md) le 2026-12-15 (un mode hors ligne pour les tâches, l'agenda et les notes ; la PWA et les notifications tiennent toujours)
- **Lot** : 00

## Contexte

Alex utilise surtout l'iPhone. SYLAS doit s'ouvrir comme une app et prévenir immédiatement (santé du système, puis briefing, rappels de prise…). Une app native demande un compte développeur, une revue Apple et une seconde base de code.

## Décision

- SYLAS est une **PWA** : manifeste (`src/app/manifest.ts`), icônes, ouverture en plein écran depuis l'écran d'accueil (Safari › Partager › Sur l'écran d'accueil).
- **Notifications Web Push** (iOS 16.4 et plus, PWA installée) avec des clés **VAPID** (`web-push`) :
  - abonnement par appareil dans Réglages › Notifications (`push_subscriptions`) ;
  - le worker pousse les notifications `warning` et `critical` en lisant le journal d'événements, une seule fois chacune (`pushed_at`) ;
  - plan unique 24 : pendant une séance de concentration, seules les `critical` sonnent ; les autres sont retenues (`push_held_at`) puis annoncées d'un seul message, sans leur titre, à la fin de la séance ;
  - un appareil désabonné (HTTP 404/410) ou en échec 10 fois de suite est oublié.
- Le contenu poussé est minimal (titre, début du texte, lien interne) : l'écran verrouillé l'affiche.
- Le service worker (`public/sw.js`) ne fait **que** les notifications : aucune donnée en cache, toujours relu (`Cache-Control: no-cache`).

## Conséquences

- Pas de mode hors ligne : SYLAS exige Tailscale de toute façon.
- Le relais des notifications passe par les serveurs d'Apple ou de Google, qui ne peuvent pas lire le contenu (chiffré de bout en bout par le protocole Web Push) mais voient qu'une notification part.
- `VAPID_SUBJECT` (adresse de contact) est transmis à ces services.

## Alternatives écartées

- App native iOS : coût de maintenance et dépendance à l'App Store.
- Notifications par mail ou SMS : lentes, et SMS payants.
- ntfy / Pushover : un service de plus ; à réévaluer si Web Push sur iOS déçoit.
