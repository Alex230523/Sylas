# Santé › Mesures : pas, énergie active, sommaire et périodes libres (fin du lot A)

- **Date** : 25 décembre 2026
- **Branche** : `claude/sante-mesures-periodes`, partie de `main` à `82bf2bf`
- **Demande d'Alex** : cahier des charges « Santé, Sport et objets connectés », lot A (écrans Santé › Mesures : navigation en sections, comparaison à la période d'avant). Pas de décision nouvelle, **aucune migration**.

## Ce qui change

- **Évolution** : les pas et l'énergie active ont leur courbe sur la période choisie (7, 30, 90 jours ou 1 an), dès qu'il y a une valeur.
- **Face à la période d'avant** : les pas et l'énergie active s'ajoutent au sommeil, à la VFC et au pouls. Ces deux mesures s'additionnent au fil de la journée : **le total d'aujourd'hui, encore partiel, ne compte pas** dans la moyenne (« jours complets »). Comme pour les autres, il faut au moins 3 jours mesurés de chaque côté, sinon rien n'est affiché.
- **Sommaire** en haut de la page : un lien vers chaque section (Évolution, Composition corporelle, Tension, Nuits, Observations, Saisir une mesure, 30 derniers jours).
- **Périodes** : en plus de 7, 30, 90 jours et 1 an, **« Tout »** (depuis le premier jour mesuré, cinq ans au plus, et c'est dit quand l'historique est plus long) et **deux dates choisies** (« Du », « Au »). Avec « Tout », aucune comparaison n'est faite : il n'y a pas de période d'avant. Des dates inversées, futures, impossibles ou distantes de plus de cinq ans retombent sur 30 jours.
- Aucun objectif de pas, aucun seuil, aucun avis : des moyennes et un écart.

## Code

- `src/domains/health/catalog.ts` : `compareFullDays` (pur).
- `src/domains/health/periods.ts` : `resolvePeriod` (pur). `src/domains/health/metrics.ts` : `earliestHealthDay` (le jour seul, jamais une valeur).
- `src/app/(owner)/sante/mesures/page.tsx` : deux courbes, deux lignes de comparaison, le sommaire.

## Tests

- Unitaire : `tests/unit/sante-observations.test.ts` (la journée en cours écartée ; pas de comparaison sous 3 jours complets).
- Unitaire : `tests/unit/sante-periodes.test.ts` (5 : défaut, « tout », borne de cinq ans, deux dates, demandes refusées).
- Intégration : `tests/integration/sante-observations.integration.ts` (premier jour mesuré).
- Bout en bout : `tests/e2e/lot-05.spec.ts` (courbe des pas, aucune comparaison avec un seul jour, sommaire qui mène à sa section, « Tout », deux dates, dates inversées, accessibilité).

## Limites

- Les sections Composition et Tension gardent leurs courbes sur un an ; seule leur comparaison suit la période choisie.
- Pas de tendance lissée.
