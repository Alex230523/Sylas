# Santé : tendance lissée et fréquence cardiaque dans le rapport (finitions du lot A)

- **Date** : 25 décembre 2026
- **Branche** : `claude/sante-finitions`, partie de `main` à `87b7473`
- **Demande d'Alex** : cahier des charges « Santé, Sport et objets connectés », lot A (tendance lissée) ; suite de l'[ADR 0062](../decisions/0062-frequence-cardiaque-du-jour.md) pour le rapport. Pas de décision nouvelle, **aucune migration**.

## Ce qui change

- **Santé › Mesures › Évolution** : sur 30 jours et plus, les courbes du sommeil, de la VFC, du pouls au repos, de la fréquence cardiaque, des pas et de l'énergie active portent un **trait fin : la moyenne glissante sur 7 jours**. Elle n'est tracée que là où la fenêtre de 7 jours compte au moins 4 mesures ; après un trou, elle s'interrompt comme la courbe. La description de l'image et une ligne sous le graphique le disent.
- Sur 7 jours, pas de trait fin : il lisserait presque toute la courbe.
- **Rapport de suivi** : une ligne « Fréquence cardiaque (moyenne du jour) », comparée à la période d'avant comme les autres moyennes ; elle part aussi dans le fichier CSV ou JSON.

## Code

- `src/lib/charts/scale.ts` : `rollingMean` (pur).
- `src/components/charts/trend-chart.tsx` : option `smooth` ; `src/app/globals.css` : `.trend-smooth`.
- `src/domains/health/report.ts` : la fréquence cardiaque parmi les mesures du jour.

## Tests

- Unitaire : `tests/unit/charts.test.ts` (fenêtre, minimum, trou, désordre), `tests/unit/sante-rapport.test.ts` (ligne de fréquence cardiaque).
- Intégration : `tests/integration/sante-observations.integration.ts` (le rapport lit la fréquence cardiaque reçue).
- Bout en bout : `tests/e2e/lot-05.spec.ts` (trait fin annoncé sur la VFC, absent sur une courbe d'un seul jour).

## Limites

- Le trait fin n'existe que sur les courbes de la période ; pas sur le poids, la composition ni les analyses.
- La fenêtre (7 jours) et le minimum (4 mesures) ne se règlent pas à l'écran.
