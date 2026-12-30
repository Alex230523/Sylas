# 2026-12-30 — G — Inventaire, étape 3 : les consommables

Troisième étape de la refonte d'Inventaire demandée par Alex le 30/12.

## Ce qui change pour Alex

- Un onglet **Consommables** dans Inventaire : ce qu'on rachète quand il n'en reste presque plus (brosses à dents, flacons, piles). Pas le stock du frigo.
- Chaque article a son stock, son **seuil d'alerte** (2 par défaut, réglable, ou aucun), le mot qui le compte (« flacon ») et l'endroit où il est rangé.
- **« J'en entame un »** retire 1. **« Racheté : +1 »** en ajoute ; « Modifier » corrige le stock d'un coup.
- Quand il en reste le seuil ou moins, l'article passe sous **« À racheter »** et SYLAS envoie **une** notification. Elle ne repart qu'après un rachat suivi d'une nouvelle baisse.
- À zéro, « J'en entame un » s'éteint : on ne retire pas ce qu'on n'a plus.

## Choix

- Migration `202612301423_consommables` : table `consumables` (un élément `consumable` par article).
- **Pas de double compte avec Santé** : les médicaments d'un traitement gardent leur stock et leur alerte dans Santé (`health_treatments`). La page le dit et y renvoie ; rien n'est copié.
- La notification ne porte pas le nom de l'article (l'écran verrouillé de l'iPhone peut l'afficher) ; les événements ne disent ni le nom ni ce qu'il reste.
- L'alerte part dans la même transaction que le geste : pas de règle planifiée à attendre.

## Reste pour les consommables

- **QR code à coller** et **bouton physique** (demandés par Alex) : pas faits ici. Le QR demande une bibliothèque de plus (à justifier) ; le bouton physique demande une entrée pour Home Assistant, avec son propre secret.
- Stock sous le seuil → ligne « à ranger » dans les courses, et remise en stock à la fin des courses : après la fusion des listes par magasin (#335).
