# 2026-12-30 — K — Inventaire, étape 8 : la wishlist partagée par un lien

Dernière étape de la refonte d'Inventaire demandée par Alex le 30/12. Décision : ADR 0081.

## Ce qui change pour Alex

- Inventaire › Wishlist, panneau **« Partager par un lien »** : donner un nom au lien (« Famille »), « Créer un lien », le copier tout de suite (il n'est montré qu'une fois).
- Qui a le lien, **sans compte**, voit les envies ouvertes (nom, prix, lien vers la boutique, catégories, description), rangées par priorité, et clique **« Je le prends »**, avec son prénom s'il veut.
- Les autres visiteurs et les proches voient « Déjà pris par … ». **Alex ne le voit jamais.**
- « Retirer » ferme un lien. « Tout remettre à zéro » efface ce qui a été coché, sans le montrer.

## Ce qu'Alex doit faire pour que le lien marche hors de son réseau

Rien n'est ouvert sur Internet par cette mise à jour. Pour qu'un lien s'ouvre chez quelqu'un d'autre : suivre `docs/runbooks/ouvrir-la-wishlist.md` (une fois). Seule l'adresse de la wishlist passe ; le cockpit reste fermé.

## Technique

Migration `202612301802_wishlist_lien_public` (`wish_share_links`, `wish_public_claims`, fonction des proches recréée). `src/domains/inventory/public-wishlist.ts` et `public-wishlist-page.ts` (HTML sans script). Route sans session `GET`/`POST /api/w/:token`, débit limité. Actions `inventory.wishlist.link.*` et `inventory.wishlist.claims.reset`, interdites aux agents.

## Limites

- Un visiteur ne peut pas décocher ; Alex ne peut que tout remettre à zéro.
- Le relais Caddy et Funnel n'ont pas été essayés ici : la vérification du runbook est à faire avant d'envoyer un lien.
- Pas de photo sur les cartes.
