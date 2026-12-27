# Biens immobiliers : repères par région (enregistrement, indexation)

- **Date** : 27 décembre 2026
- **Branche** : `claude/finances-biens-regles-par-region`, partie de `claude/finances-biens-montants-reels` (PR #302) parce qu'elle touche les mêmes fichiers ; à fusionner après #302.
- **Demande d'Alex** : fiscalité, certificats et indexation du loyer ; biens à Bruxelles, en Wallonie ou à l'étranger.
- **Décision** : [ADR 0072](../decisions/0072-reperes-par-region.md), avec les sources.

## Ce qui change

- **Fiche d'un bien** : certificat PEB (classe, fin de validité) et revenu cadastral non indexé.
- **Bail** : date de signature et loyer de base du contrat.
- **Enregistrement du bail** (Bruxelles, Wallonie) : rappel « à enregistrer avant le… » deux mois après la signature, ou « en retard » ; la règle et sa source sous la liste des baux.
- **Indexation du loyer**, sous chaque bail d'habitation en cours : les conditions avec ce que SYLAS en sait, les deux mois dont il faut l'indice santé, un calcul en direct à partir des deux indices saisis, et les liens vers la page de la région et vers Statbel.
  - Formule de base et anniversaire arrivé : un bouton note le nouveau loyer sur le bail.
  - Bail ancien avec un mauvais PEB (ou sans PEB noté) : SYLAS dit qu'une formule adaptée s'applique, montre le plafond, et renvoie à la page officielle.
- **Rappel d'indexation** sur les écrans des biens, du mois qui précède l'anniversaire jusqu'à trois mois après.

## Comment c'est fait

- Migration `202612271347_finances_biens_reperes` : trois colonnes sur `properties`, quatre sur `property_leases`.
- `src/domains/finances/property-region.ts` (pur) : dates, enregistrement, formule, choix de la formule, conditions, rappels, sources et date de relecture.
- `src/components/finances/indexation-calculator.tsx` : composant client, même fonction de calcul que les tests.
- Aucune action nouvelle : le bail et la fiche se modifient par les actions existantes.

## Tests

- Unitaire : `tests/unit/biens-reperes-region.test.ts` (15 : dates, enregistrement, formule, mois des indices, formules adaptées, conditions, rappels, remarques, sources).
- Intégration : 1 de plus (champs gardés, indexation notée, autres modifications sans effet sur eux).
- Bout en bout : un parcours de plus dans `finances-biens` (règle d'enregistrement, conditions, calcul 900 × 121 ÷ 110 = 990, PEB et signature notés ; accessibilité).

## Limites

- Repères, pas un avis juridique. Relus le 27/12/2026 ; rien ne rappelle de les relire.
- Les formules adaptées (facteur de correction à Bruxelles, formule wallonne des baux anciens) ne sont pas calculées.
- Les indices santé se saisissent à la main.
- Pas de garantie locative, de précompte, d'impôt sur les loyers ni de droits d'enregistrement.
- Flandre et étranger : rien.
- Le bouton « Noter ce loyer sur le bail » n'a pas été essayé de bout en bout (il dépend de la date du jour) : il est couvert par le test d'intégration.

## Reste à faire (même demande)

1. Rappels sur Aujourd'hui : loyer qui ne se voit pas, fin de bail et préavis, enregistrement, indexation, échéances du bien (PEB, assurance, chaudière).
