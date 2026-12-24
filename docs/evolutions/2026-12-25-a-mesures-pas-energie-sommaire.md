# Santé › Mesures : pas, énergie active et sommaire (fin du lot A)

- **Date** : 25 décembre 2026
- **Branche** : `claude/sante-mesures-periodes`, partie de `main` à `82bf2bf`
- **Demande d'Alex** : cahier des charges « Santé, Sport et objets connectés », lot A (écrans Santé › Mesures : navigation en sections, comparaison à la période d'avant). Pas de décision nouvelle, **aucune migration**.

## Ce qui change

- **Évolution** : les pas et l'énergie active ont leur courbe sur la période choisie (7, 30, 90 jours ou 1 an), dès qu'il y a une valeur.
- **Face à la période d'avant** : les pas et l'énergie active s'ajoutent au sommeil, à la VFC et au pouls. Ces deux mesures s'additionnent au fil de la journée : **le total d'aujourd'hui, encore partiel, ne compte pas** dans la moyenne (« jours complets »). Comme pour les autres, il faut au moins 3 jours mesurés de chaque côté, sinon rien n'est affiché.
- **Sommaire** en haut de la page : un lien vers chaque section (Évolution, Composition corporelle, Tension, Nuits, Observations, Saisir une mesure, 30 derniers jours).
- Aucun objectif de pas, aucun seuil, aucun avis : des moyennes et un écart.

## Code

- `src/domains/health/catalog.ts` : `compareFullDays` (pur).
- `src/app/(owner)/sante/mesures/page.tsx` : deux courbes, deux lignes de comparaison, le sommaire.

## Tests

- Unitaire : `tests/unit/sante-observations.test.ts` (la journée en cours écartée ; pas de comparaison sous 3 jours complets).
- Bout en bout : `tests/e2e/lot-05.spec.ts` (courbe des pas, aucune comparaison avec un seul jour, sommaire qui mène à sa section).

## Limites

- Les périodes « tout » et personnalisée ne sont pas faites.
- Pas de tendance lissée.
