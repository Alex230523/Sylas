# Santé : rapport de suivi sur une semaine ou un mois (lot C, troisième partie)

- **Date** : 24 décembre 2026
- **Branche** : `claude/sante-rapports`, partie de `main` à `20e96ac`
- **Demande d'Alex** : cahier des charges « Santé, Sport et objets connectés », section 7. Décision : [ADR 0061](../decisions/0061-rapport-de-suivi.md).

## Ce qui change

- **Santé › Mesures › Rapport de suivi** (`/sante/mesures/rapport`, zone protégée) : sur 7 ou 30 jours, par mesure, la valeur de la période, les jours mesurés, l'étendue, la période d'avant, l'écart et la provenance ; les prises de tension une à une ; une section « À vérifier » (plusieurs provenances, masse maigre impossible).
- **Emporter le rapport** : CSV (point-virgule, virgule décimale) ou JSON, rendu au navigateur après une connexion récente, noté à l'audit sans valeur, rangé nulle part dans SYLAS.
- Lien « Rapport de suivi » depuis Santé › Mesures.

Aucune migration. Rien n'est stocké.

## Tests

- Unitaires : `tests/unit/sante-rapport.test.ts` (5 : jours mesurés seulement, écart avec assez de jours, dernière valeur, constats, CSV sûr).
- Intégration : un cas dans `tests/integration/sante-observations.integration.ts` (lecture chiffrée, provenance, rien d'écrit).
- Bout en bout : `tests/e2e/lot-05.spec.ts` (zone verrouillée, fichier refusé sans reconfirmation, tableau, 390 px, accessibilité, fichier, audit).

## Limites

- Données fictives ; pas de PDF ; pas de rapport automatique.
- Les rapprochements avec les séances de sport (régularité, charge) ne sont pas faits.

## Reste à faire

Rapprochements avec les entraînements (à cadrer par source), courbe d'un capteur sur 24 heures, rappels neutres ; lot B (centre des appareils, import de fichier).
