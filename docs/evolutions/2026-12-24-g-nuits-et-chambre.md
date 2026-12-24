# Santé : nuits et air de la chambre (lot C, deuxième partie)

- **Date** : 24 décembre 2026
- **Branche** : `claude/sante-nuits-et-chambre`, partie de `main` à `20e96ac` (après #205 et #206)
- **Demande d'Alex** : cahier des charges « Santé, Sport et objets connectés », sections 5.6 et 7.1. Décision : [ADR 0060](../decisions/0060-nuits-et-air-de-la-chambre.md).

## Ce qui change

- **Santé › Mesures › Nuits et air de la chambre** : coupé par défaut. Alex coche les capteurs de sa chambre (parmi ceux dont Maison garde l'historique, 6 au plus) et active. Tableau par nuit : durée de sommeil, puis par capteur la moyenne, l'étendue et le nombre de relevés sur le nombre attendu, entre le coucher et le réveil donnés par Apple Santé. Suit la période choisie pour les courbes.
- Nuits écartées et comptées : sans heure de coucher ou de réveil ; sans assez de relevés (moins de la moitié).
- Rien n'est stocké, rien n'apparaît dans Maison ni chez un proche. Action `health.sleep_environment.save` (connexion récente, interdite aux agents).
- `windowStats` dans le module Maison : des relevés sur des fenêtres de temps, sans notion de nuit.

## Migration

`202612241604_sante_nuits_et_chambre.sql` : une table d'une ligne (activé ou non, capteurs désignés). À appliquer au prochain déploiement, par Alex.

## Tests

- Intégration : `tests/integration/sante-nuits-chambre.integration.ts` (4 : coupé par défaut, seulement des capteurs historisés, relevés de la nuit seulement, nuits écartées et comptées, coupure, aucun résultat stocké).
- Bout en bout : `tests/e2e/lot-05.spec.ts` (coupé, activé, accessibilité, coupé).

## Limites

- Aucune vraie nuit ni vrai capteur : données fictives.
- Pas de comparaison entre groupes de nuits, pas de rapport hebdomadaire ou mensuel.

## Reste à faire (lot C)

Courbe d'un capteur sur 24 heures, rapports locaux (semaine, mois), rappels neutres ; lot B (centre des appareils, import de fichier).
