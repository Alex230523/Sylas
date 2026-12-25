# Maison : la journée d'un capteur, heure par heure (lot C)

- **Date** : 24 décembre 2026
- **Branche** : `claude/maison-courbe-24h`, partie de `main` à `7158e96`
- **Demande d'Alex** : cahier des charges « Santé, Sport et objets connectés », lot C (historique des capteurs de la maison). S'appuie sur l'[ADR 0059](../decisions/0059-historique-des-capteurs.md) ; pas de décision nouvelle, **aucune migration**.

## Ce qui change

- **Maison › Qualité de l'air et environnement** : chaque capteur suivi a, au-dessus de sa courbe « moyenne du jour », une courbe **« 24 dernières heures, par heure »** (moyenne de l'heure).
- **Une heure sans relevé coupe la courbe** : jamais un zéro, jamais un trait tiré par-dessus le trou. Le nombre d'heures sans relevé est dit dans le titre et dans la description de l'image.
- « Voir les valeurs » donne, heure par heure, la moyenne, l'étendue (minimum – maximum) et le nombre de relevés ; une heure vide y est écrite « pas de relevé ».
- Toujours aucun seuil, aucune couleur d'alerte, aucun avis (ADR 0059).
- Le graphique est rendu par le serveur, sans script.

## Code

- `src/domains/home/sensor-history.ts` : `hourlyReadings` (une requête paramétrée, 72 heures au plus, rien après « maintenant ») et `hourSlots` (pur).
- `src/components/charts/hour-chart.tsx` : `HourChart`, avec les classes du graphique de tendance.
- `src/app/(owner)/maison/page.tsx` : la courbe dans chaque pièce.

## Tests

- Unitaire : `tests/unit/maison-historique.test.ts` (découpage en heures pleines).
- Intégration : `tests/integration/maison-historique.integration.ts` (moyenne, étendue et nombre par heure ; heure vide absente ; relevés de plus de 24 h et futurs écartés ; capteur sans relevé).
- Bout en bout : `tests/e2e/lot-09.spec.ts` (une heure relevée sur 24, 23 dites sans relevé ; accessibilité axe).

## Limites

- Jamais essayé avec un vrai Home Assistant : les relevés des tests sont fictifs.
- La fenêtre affichée est fixe (24 heures). Pas de choix 48 h / 72 h à l'écran, pas de comparaison entre deux journées.
- Les heures sont affichées à l'heure de Bruxelles.
