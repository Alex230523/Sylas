# 0049 — Hors ligne, version 1 : tâches, agenda, notes

- **Date** : 2026-12-15
- **Statut** : Acceptée (mise en œuvre au lot 19)
- **Lot** : 13 (décision), 19 (mise en œuvre)
- **Remplace en partie** : [0011](0011-pwa-et-notifications.md) (« pas de mode hors ligne » ; la PWA et les notifications tiennent toujours)

## Contexte

Le Masterplan (§8) demande de consulter et modifier l'essentiel sans connexion. Le service worker ne met aujourd'hui rien en cache.

## Décision

- Version 1 : tâches, agenda (lecture et création), notes.
- Un journal d'opérations dans le navigateur, chacune avec son identifiant (rejouer ne double rien), appliquées par la couche d'actions au retour du réseau ; un numéro de version par élément ; un conflit est montré, jamais écrasé en silence ; suppression = pierre tombale.
- Données locales chiffrées par une clé WebCrypto non exportable ; chaque écran hors ligne affiche l'heure de la dernière synchro.

## Conséquences

- Sur iOS, la persistance des données locales n'est pas garantie et Safari ne synchronise pas en arrière-plan : la synchro part à l'ouverture.
- La clé locale protège contre la copie du disque, pas contre un appareil déverrouillé.

## Alternatives écartées

- **Tout hors ligne d'un coup** : trop de surface de conflits pour un premier pas.

## Mise en œuvre (lot 19, 17 décembre 2026)

- **Copie** : `GET /api/hors-ligne/donnees` rend les tâches actives (500 au plus), l'agenda des 30 jours, les 100 notes les plus récentes (texte brut, 20 000 caractères au plus) et les contextes. La page la garde dans IndexedDB, chiffrée en AES-GCM par une clé WebCrypto créée sur l'appareil, non exportable, effacée à la déconnexion.
- **Version** d'un élément : `items.updated_at` en microsecondes. Une modification hors ligne porte la version vue ; le serveur la compare sous verrou (`SELECT … FOR UPDATE`) et rend un conflit si elle a changé.
- **Opérations** : `tasks.create`, `tasks.update` (titre, échéance, état), `calendar.event.create`, `notes.note.create`, appliquées par `runAction` (`src/actions/offline.ts`), chacune dans sa transaction et inscrite dans `offline_operations` (90 jours) sous son identifiant : la rejouer rend la même réponse. Une panne n'est pas un refus : l'opération reste en attente.
- **Pas de suppression** en version 1 : la « pierre tombale » prévue ci-dessus attend qu'on en ait besoin.
- **Service worker** (`public/sw.js`) : il garde la page `/hors-ligne` (sans donnée, hors de la coquille d'Alex) et les fichiers `/_next/static` qu'elle nomme, repris toutes les 6 heures ; sans réseau (ou relais en 502 à 504), toute navigation est renvoyée vers `/hors-ligne?depuis=<chemin>`. Il ne met en cache aucune route `/api` ni aucune autre page.
- **Synchro** : à l'ouverture, toutes les 10 minutes depuis chaque page d'Alex, au retour du réseau et au bouton ; le verrou du navigateur (`navigator.locks`) n'est tenu que pour lire et écrire la copie, jamais pendant le réseau.
