# Santé : séances et récupération (lot C)

- **Date** : 25 décembre 2026
- **Branche** : `claude/sante-seances-et-recuperation`, partie de `main` à `0392838`
- **Demande d'Alex** : rapprochements avec les séances de sport, accord du 25 décembre 2026. Décision : [ADR 0064](../decisions/0064-seances-et-recuperation.md). **Aucune migration.**

## Ce qui change

- **Santé › Mesures › Séances et récupération** (nouvelle section, au sommaire) : sur la période choisie, la durée de sommeil de la nuit qui suit une séance, la VFC et le pouls au repos du lendemain, face aux autres jours.
- Les séances sont celles que SYLAS garde (Apple Santé, salle, saisie). **Strava n'est jamais lu.** Seul le jour de la séance compte.
- Il faut 5 jours mesurés de chaque côté ; sinon la page le dit.
- Deux moyennes, aucune cause affirmée, rien de stocké.

## Code

- `src/domains/health/session-recovery.ts` : `afterSessionSplit` (pur), `MIN_DAYS_PER_GROUP`.
- `src/app/(owner)/sante/mesures/page.tsx` : la section, qui lit les jours de séance avec `workoutFacts` (déjà existant).

## Tests

- Unitaire : `tests/unit/sante-seances-recuperation.test.ts` (4 : deux moyennes, bornes de la période, trop peu de jours, changement de mois).
- Bout en bout : `tests/e2e/lot-05.spec.ts` (section au sommaire, mention de Strava, message « pas assez de jours »).

## Limites

- L'affichage des deux moyennes n'est couvert que par les tests unitaires, pas par un parcours de bout en bout.
- Jamais essayé avec de vraies séances et de vraies mesures.
- Ni l'heure, ni la durée, ni l'intensité de la séance ne sont prises en compte.
