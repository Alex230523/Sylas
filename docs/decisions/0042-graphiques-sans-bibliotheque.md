# 0042 — Petits graphiques en SVG, sans bibliothèque

- **Date** : 2026-12-09
- **Statut** : Acceptée
- **Évolution** : [graphiques des mesures](../evolutions/2026-12-09-d-graphiques-des-mesures.md)

## Contexte

Santé › Mesures montrait des moyennes et un tableau ; Alex veut voir l'évolution (sommeil, VFC, pouls au repos, poids). D'autres écrans en voudront (finances, sport). AGENTS.md interdit les bibliothèques d'interface et demande une raison écrite pour toute dépendance.

## Décision

- **Un composant `TrendChart`** (`src/components/charts/trend-chart.tsx`) dessine en SVG une série par graphique : courbe de 2 px à la couleur d'accent, grille discrète, graduations rondes, dernier point marqué ; au survol ou au doigt, une ligne verticale et la valeur du jour. Le titre nomme la série : pas de légende.
- **Les calculs sont purs** (`src/lib/charts/scale.ts`) et testés : bornes avec un peu d'air, pas rond le plus proche du pas idéal, jours d'une période, courbe **interrompue** après plusieurs jours sans mesure (on n'invente pas la semaine où la montre est restée sur la table ; trois jours par défaut, 45 pour des pesées).
- **Accessibilité** : chaque graphique est une image dont le nom résume la série (période, nombre de jours mesurés, plus bas, plus haut, moyenne, dernière valeur), et ses valeurs sont dans un tableau dépliable.
- **Santé** : les graphiques sont dans la zone protégée de `/sante/mesures` ; les valeurs sont déchiffrées côté serveur comme le tableau, rien de plus ne sort.

## Conséquences

- Aucune dépendance ; le même composant servira aux autres évolutions (historique des finances).
- Les couleurs viennent des jetons du thème.

## Alternatives écartées

- **Une bibliothèque (Recharts, Chart.js, uPlot)** : du poids et des mises à jour pour quatre courbes.
- **Plusieurs séries sur un graphique, deux axes** : illisible ; une mesure, un graphique.
