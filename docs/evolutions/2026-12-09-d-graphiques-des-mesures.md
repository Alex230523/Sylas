# 2026-12-09 — D — Santé : graphiques des mesures

Décision : [ADR 0042](../decisions/0042-graphiques-sans-bibliotheque.md).

## Périmètre

Santé › Mesures (zone protégée) : des courbes d'évolution au-dessus de la forme du jour, des pesées et du tableau des 30 derniers jours. Aucune migration, aucune nouvelle dépendance.

## Ce qui a changé

- **Quatre graphiques** : sommeil, variabilité cardiaque (VFC), pouls au repos — sur 30 ou 90 jours (`?periode=30|90`) — et poids sur un an.
- **Lecture** : courbe interrompue après des jours sans mesure, dernier point marqué et rappelé à côté du titre, valeur du jour au survol ou au doigt ; valeurs en tableau dépliable (« Voir les valeurs »).
- **Code** : `src/lib/charts/scale.ts` (pur), `src/components/charts/trend-chart.tsx`, styles `.trend-*` dans `globals.css`.

## Tests

- Unitaires (`charts.test.ts`) : bornes, graduations, position, jours d'une période, courbe interrompue, résumé.
- Bout en bout (lot 5) : les courbes résumées pour un lecteur d'écran, la dernière pesée, le tableau d'une courbe, le passage à 90 jours ; axe sans violation.

## Reste à faire

- Les mêmes courbes pour le sport (séances par semaine) et l'historique des finances.
