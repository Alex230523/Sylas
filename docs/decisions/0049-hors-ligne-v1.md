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
