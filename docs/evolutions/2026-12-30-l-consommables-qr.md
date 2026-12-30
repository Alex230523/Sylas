# 2026-12-30 — L — Inventaire, étape 3b : le QR code des consommables

Suite des consommables (étape 3) : Alex voulait retirer 1 par un bouton dans SYLAS (fait), par un QR code à coller (ici), et par un vrai bouton physique (reste à faire).

## Ce qui change pour Alex

- Chaque consommable a **sa page** (`/inventaire/consommables/<id>`), avec deux gros boutons : « J'en entame un » et « Racheté : +1 ».
- Cette page montre son **QR code**. Scanné avec l'iPhone (Tailscale allumé), il ouvre la page.
- **« QR codes à coller »**, en haut de Consommables : une feuille avec le QR code de chaque article, son nom et son rangement, à imprimer et à découper.

## Choix

- **Scanner n'enlève rien** : le QR ouvre la page, et c'est le bouton qui retire 1. Un lien ne doit jamais modifier quoi que ce soit à lui seul (un aperçu de lien, un double scan retireraient sinon du stock).
- Le QR porte l'adresse de SYLAS sur le tailnet : il ne marche que sur les appareils d'Alex, session ouverte.
- Aucune dépendance ajoutée : l'encodeur QR de SYLAS (`src/lib/qr.ts`, déjà utilisé pour le second facteur). Aucune migration.

## Bouton physique (même jour, PR suivante)

- Une portée de jeton de plus, **« Consommables »** (Réglages › Raccourcis iOS) : elle ne permet que de retirer 1 à un consommable.
- `POST /api/capture/consommable` avec `{ "id": "…" }` : même fonction que le bouton de la page (`moveConsumable`), donc même alerte sous le seuil. Deux appuis en 5 secondes sur le même article n'en comptent qu'un ; 20 appuis par minute par jeton ; à zéro, refus.
- La réponse dit ce qu'il reste, jamais le nom de l'article.
- La page de l'article montre l'adresse et le corps à recopier. Mode d'emploi : `docs/runbooks/bouton-consommable.md` (étiquette NFC ou Raccourci iOS ; bouton connecté par Home Assistant).
- Migration `consommables_bouton` : la portée ajoutée à la contrainte de `capture_tokens`. Rien n'est supprimé.

## Reste

- Jamais essayé avec un vrai bouton, une étiquette NFC ni Home Assistant.
