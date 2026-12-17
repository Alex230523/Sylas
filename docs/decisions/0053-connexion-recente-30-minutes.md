# 0053 — Connexion récente : 30 minutes au lieu de 10

- **Date** : 2026-12-17
- **Statut** : Acceptée
- **Remplace en partie** : [0008](0008-authentification.md) (« connexion récente (10 min) ») et, par conséquence, la durée citée par [0024](0024-sante-chiffree.md) et [0025](0025-documents-coffre-et-paperless.md)

## Contexte

Les zones sensibles (sécurité, applications OAuth, boîtes mail, agents, proches, finances, coffre, santé) demandent une connexion de moins de 10 minutes. En pratique, Alex doit reconfirmer (Face ID) presque à chaque passage dans les réglages, y compris au milieu d'un branchement : le retour de Google ou Microsoft arrive parfois après la fenêtre.

## Décision

- Demande d'Alex du 17 décembre 2026 : la connexion reste « récente » **30 minutes** (`RECENT_AUTH_SECONDS`, `src/lib/auth/config.ts`), pour toutes les zones sensibles, santé comprise.
- Le reste ne change pas : Face ID pour reconfirmer, sessions de 12 h sans activité, audit de chaque ouverture de la zone santé et du coffre.

## Conséquences

- Un appareil laissé ouvert et déverrouillé donne accès aux zones sensibles pendant 30 minutes après la connexion, au lieu de 10. L'appareil reste protégé par son propre verrouillage, et SYLAS n'est joignable que par Tailscale.
- Si la santé doit revenir à 10 minutes seule, ce sera une durée propre à la zone santé (une nouvelle fiche).

## Alternatives écartées

- **Garder 10 minutes** : la gêne poussait à passer par des chemins de contournement (recharger, recommencer), sans gain réel sur un appareil personnel.
