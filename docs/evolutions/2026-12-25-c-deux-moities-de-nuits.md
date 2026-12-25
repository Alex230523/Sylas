# Santé : deux moitiés de nuits, par capteur (lot C)

- **Date** : 25 décembre 2026
- **Branche** : `claude/sante-groupes-de-nuits`, partie de `main` après la fusion de #232
- **Demande d'Alex** : comparaison entre groupes de nuits, « le mieux selon toi » (25 décembre 2026). Décision : [ADR 0063](../decisions/0063-deux-moities-de-nuits.md). **Aucune migration.**

## Ce qui change

- **Santé › Mesures › Nuits et air de la chambre** (quand le rapprochement est activé) : sous le tableau des nuits, « Deux moitiés de nuits, par capteur ». Pour chaque capteur : la moitié basse et la moitié haute de tes nuits, l'étendue du capteur, le nombre de nuits et la durée de sommeil moyenne.
- Il faut 7 nuits de chaque côté pour un même capteur sur la période choisie ; sinon la page le dit et n'affiche rien.
- Aucun seuil, aucune cause affirmée, rien de stocké.

## Code

- `src/domains/health/sleep-environment.ts` : `nightHalves` (pur), `MIN_NIGHTS_PER_HALF`.
- `src/app/(owner)/sante/mesures/page.tsx` : le bloc sous le tableau des nuits.

## Tests

- Unitaire : `tests/unit/sante-moities-de-nuits.test.ts` (4 : coupure 7 / 7, nuit du milieu mise de côté, trop peu de nuits, moitiés qui se touchent).
- Bout en bout : `tests/e2e/lot-05.spec.ts` (une nuit fictive relevée : le tableau la montre, la coupure dit qu'il manque des nuits ; accessibilité).

## Limites

- L'affichage des deux moitiés avec 14 nuits n'est couvert que par les tests unitaires, pas par un parcours de bout en bout.
- Jamais essayé avec de vraies nuits ni un vrai capteur.
- Sur 30 jours, la coupure apparaît rarement : choisir 90 jours ou plus.
