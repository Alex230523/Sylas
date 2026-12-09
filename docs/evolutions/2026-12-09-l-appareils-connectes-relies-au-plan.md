# 2026-12-09 — L — Appareils connectés reliés au plan sans identifiant

Modules : [Maison](../cahier-des-charges/maison-streameo.md), [Homestead](../cahier-des-charges/homestead.md). Question d'Alex : comment ajouter un appareil connecté, et le rattacher à l'électricité ou à l'eau le plus facilement possible.

## Ce qui a changé

- **Avant** : un flux du plan (électricité, eau…) se reliait à un capteur en tapant son identifiant Home Assistant (`sensor.allee_energie`).
- **Plan 3D** : dans la fenêtre Énergie ou Eau d'une partie, « Appareil de Home Assistant » est une liste : les compteurs dont l'unité va avec le réseau choisi en tête (« Conseillés pour : Électricité »), puis les autres ; choisir un compteur reprend son nom et règle le réseau. Sans Home Assistant, la fenêtre dit où commencer.
- **Maison** : dans Capteurs, un compteur en kWh, W, L ou m³ propose « Relier au plan » (partie du Homestead et sens, deux choix) ; un compteur relié l'affiche (« Relié au plan : Électricité · Maison principale »). Un bloc « Ajouter un appareil connecté » rappelle les trois étapes.
- **Cœur** : `networkForUnit` (pur, `plan-format.ts`) donne le réseau d'une unité ; la vue du plan porte les compteurs (`meters`).
- **Runbook** : [ajouter-un-appareil-connecte.md](../runbooks/ajouter-un-appareil-connecte.md).

## Tests

- Unitaires (`homestead-plan.test.ts`) : réseau d'une unité (kWh, W, m³, L/min, kg ; rien pour °C).
- Intégration (`homestead-plan.integration.ts`) : la vue du plan liste les compteurs, ceux d'un réseau d'abord.
- Bout en bout (`lot-10.spec.ts`) : le compteur électrique du faux Home Assistant est conseillé pour l'électricité, son nom se remplit, la valeur mesurée s'affiche ; depuis Maison, « Relier au plan » en deux choix ; axe passe.
