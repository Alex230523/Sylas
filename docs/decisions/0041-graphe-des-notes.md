# 0041 — Graphe des notes, sans bibliothèque

- **Date** : 2026-12-09
- **Statut** : Acceptée
- **Évolution** : [graphe des notes](../evolutions/2026-12-09-a-graphe-des-notes.md)

## Contexte

Alex veut voir ses notes « comme dans Obsidian » : des boules reliées par leurs liens. Les notes ont déjà ce qu'il faut : chaque `[[lien]]` est un lien `mentions` dans `item_links` ([ADR 0032](0032-notes-blocs-et-recherche-locale.md)), et chaque note montre ses rétroliens.

## Décision

- **Une vue Notes › Graphe** : chaque note (hors modèles et notes retirées) est une boule, chaque lien `mentions` un trait. Les éléments qu'une note mentionne (tâche, contact, livre…) sont des boules plus petites, grises, qu'on peut cacher ; les notes sans lien aussi. Une note très reliée est plus grosse (taille plafonnée).
- **Un graphe local sur chaque note** : la note, ses voisines et les voisines de ses voisines.
- **Mise en place par forces, écrite ici** (`graph-format.ts`, pur, testé) : les boules se repoussent, les traits les rapprochent, un léger rappel vers le centre, et le mouvement refroidit puis s'arrête. Dessin sur un `<canvas>` 2D, couleurs prises dans les jetons du thème.
  - Pas de nouvelle dépendance (`d3-force`, `sigma`…) : une centaine de lignes suffisent pour quelques milliers de boules, et AGENTS.md demande une raison écrite pour chaque dépendance.
  - Au-delà de 2 000 notes, le graphe garde les plus récentes et le dit.
- **Gestes** : survoler éclaire les voisines, un clic ouvre, glisser déplace une boule ou la vue, molette ou deux doigts pour zoomer, « Chercher une note » met en avant ce qui correspond. Sans animation quand le système le demande (`prefers-reduced-motion`).
- **Accessibilité** : la toile est une image avec un nom qui dit ce qu'elle montre ; la même chose existe en liste (chaque note, ce qu'elle relie), lisible au clavier et au lecteur d'écran.
- **Santé** : un élément de santé mentionné apparaît sous le seul nom « Santé », jamais avec son titre — un graphe se regarde de loin, parfois par-dessus l'épaule.

## Conséquences

- Rien n'est écrit en base, rien ne sort du NAS ; la page passe par `requireOwnerPage`.
- Les liens « proches par le sens » (recherche par le sens) ne sont pas des traits : ce serait un autre calcul, à décider plus tard.

## Alternatives écartées

- **Une bibliothèque de graphe** : du poids, une dépendance de plus à tenir à jour, pour un calcul court.
- **La 3D (Three.js, déjà là)** : plus spectaculaire, moins lisible ; le graphe d'Obsidian est en 2D pour cette raison.
- **Des traits pour les liens « related » ou « prepares »** : seuls les `[[liens]]` sont des choix d'Alex dans le texte ; les autres liens restent sur la fiche de la note.
