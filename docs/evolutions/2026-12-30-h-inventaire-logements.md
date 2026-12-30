# 2026-12-30 — H — Inventaire, étape 5 : un onglet par logement

Suite de la refonte d'Inventaire demandée par Alex le 30/12 (l'étape 4, le lien avec les courses, attend les listes par magasin).

## Ce qui change pour Alex

- Un onglet **Logements** dans Inventaire, avec **un sous-onglet par logement** : « Chez moi », le Homestead, et chaque bien de Finances › Biens coché **« J'utilise ce logement »** (et en cours). Cocher un bien fait naître son onglet ; le décocher le retire.
- Chaque logement montre ce qui y est rangé : les **objets** (par pièce, avec leur valeur) et les **consommables** (avec leur stock).
- **« Rangé dans »** se choisit sur la fiche d'un objet, sur la carte d'un consommable, ou directement dans l'onglet d'un logement ; le choix s'enregistre tout de suite.
- **« Tout ranger ici »** range d'un clic tout ce qui ne dit pas encore où il est (ce qui est déjà ailleurs ne bouge pas).

## Choix

- **Pas de liste de logements en plus** : les logements viennent des deux maisons du plan 3D et des biens de Finances. Une seule source, pas de double saisie.
- Migration `202612301510_inventaire_logements` : deux colonnes sur `inventory_objects` et sur `consumables` (maison du plan, ou bien de Finances ; jamais les deux).
- Un bien décoché ou archivé perd son onglet ; ses objets et consommables restent dans l'inventaire, à ranger ailleurs.
- Les livres gardent leur place par meuble et étagère dans Bibliothèque : l'onglet d'une maison y renvoie.
- Les événements disent le genre de logement (maison ou bien), jamais lequel.

## Limites

- Les sous-onglets sont sous « Logements », pas directement dans la barre du module : cette barre vient du plan du site, qui est fixe.
- « Chez moi » et un bien de Finances qui serait le même endroit sont deux logements distincts : SYLAS ne peut pas le deviner.
- Les livres ne se rangent pas dans un bien de Finances (pas de plan, donc pas d'étagères).
