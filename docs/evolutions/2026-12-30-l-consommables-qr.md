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

## Reste

- Le bouton physique : il lui faut une entrée dédiée (Home Assistant), avec son propre secret ; le matériel reste à choisir par Alex.
