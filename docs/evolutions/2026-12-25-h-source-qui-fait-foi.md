# Santé : la source qui fait foi (lot B)

- **Date** : 25 décembre 2026
- **Branche** : `claude/sante-source-qui-fait-foi`, partie de `main` à `d27b708`
- **Demande d'Alex** : « Source qui fait foi » (25 décembre 2026). Décision : [ADR 0065](../decisions/0065-source-qui-fait-foi.md). **Aucune migration** (la désignation est dans la fiche d'appareil, chiffrée).

## Ce qui change

- **Santé › Appareils** : sur chaque fiche, des cases « Fait foi pour » (toutes les mesures sauf la tension). Il faut un « nom dans les mesures reçues ». Une seule fiche par mesure ; la fiche dit pour quoi elle fait foi.
- **Valeur du jour** : le jour où l'appareil désigné a mesuré, seules ses observations comptent, dans Santé › Mesures (composition, oxygène, respiration, comparaisons) et dans le rapport de suivi. Les autres observations restent dans « Observations à leur heure ».
- **Poids du jour** : il suit la balance désignée et se recalcule pour tous les jours quand la désignation change.
- **Santé › Mesures** rappelle quelle source fait foi, avec un lien vers Appareils.
- Sans désignation, rien ne change.

## Code

- `src/domains/health/authority.ts` (nouveau) : `readAuthority`, `preferAuthority`, `isAuthoritative`.
- `src/domains/health/devices.ts` : champ `authoritativeFor`, règles à l'enregistrement, recalcul du poids ; `removeDevice` reçoit le trousseau.
- `src/domains/health/observations.ts` : `projectWeightDay` suit la désignation ; `reprojectWeightDays`.
- `src/domains/health/report.ts`, pages Mesures et Appareils, formulaire de fiche.

## Tests

- Unitaire : `tests/unit/sante-source-qui-fait-foi.test.ts` (4).
- Intégration : `tests/integration/sante-appareils.integration.ts` (poids du jour suivi, jour sans la balance désignée, refus, recalcul au retrait de la désignation puis de la fiche, observations toutes gardées).
- Bout en bout : `tests/e2e/lot-05.spec.ts` (case cochée sur une fiche, dite sur la fiche, pas de case pour la tension).

## Limites

- **La tuile « Graisse corporelle » d'Aujourd'hui** (PR #254, pas encore fusionnée au départ de cette branche) ne suit pas encore la désignation : à brancher dès que #254 est sur `main`.
- Jamais essayé avec deux vrais appareils.
- Le recalcul du poids relit tous les jours pesés : quelques secondes au plus sur plusieurs années.
