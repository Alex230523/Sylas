# Biens immobiliers : repères par région et rappels sur Aujourd'hui

- **Date** : 27 décembre 2026
- **Branche** : `claude/finances-biens-regles-par-region`, partie de `claude/finances-biens-montants-reels` (PR #302) parce qu'elle touche les mêmes fichiers ; à fusionner après #302.
- **Demande d'Alex** : fiscalité, certificats et indexation du loyer ; biens à Bruxelles, en Wallonie ou à l'étranger.
- **Décisions** : [ADR 0072](../decisions/0072-reperes-par-region.md) (repères, avec les sources) et [ADR 0073](../decisions/0073-rappels-des-biens-sur-aujourdhui.md) (rappels).

## Ce qui change

- **Fiche d'un bien** : certificat PEB (classe, fin de validité) et revenu cadastral non indexé.
- **Bail** : date de signature et loyer de base du contrat.
- **Enregistrement du bail** (Bruxelles, Wallonie) : rappel « à enregistrer avant le… » deux mois après la signature, ou « en retard » ; la règle et sa source sous la liste des baux.
- **Indexation du loyer**, sous chaque bail d'habitation en cours : les conditions avec ce que SYLAS en sait, les deux mois dont il faut l'indice santé, un calcul en direct à partir des deux indices saisis, et les liens vers la page de la région et vers Statbel.
  - Formule de base et anniversaire arrivé : un bouton note le nouveau loyer sur le bail.
  - Bail ancien avec un mauvais PEB (ou sans PEB noté) : SYLAS dit qu'une formule adaptée s'applique, montre le plafond, et renvoie à la page officielle.
- **Rappel d'indexation** sur les écrans des biens, du mois qui précède l'anniversaire jusqu'à trois mois après.

## Rappels sur Aujourd'hui (ADR 0073)

- « À savoir » gagne des lignes « Biens » : loyer qui ne se voit pas, logement vide, bail à son terme, enregistrement, indexation, problèmes à régler, certificat PEB qui expire. Le nom du bien, pas de montant, un lien vers la bonne partie de la fiche. Six lignes au plus, les plus pressantes d'abord.
- Seulement pour un bien « en cours ». Sans bien en cours, la page Aujourd'hui fait une lecture de plus, pas davantage.
- `src/domains/finances/property-facts.ts` ; une ligne dans `src/app/(owner)/page.tsx` ; une couleur d'étiquette dans `globals.css`.

## Comment c'est fait

- Migration `202612271347_finances_biens_reperes` : trois colonnes sur `properties`, quatre sur `property_leases`.
- `src/domains/finances/property-region.ts` (pur) : dates, enregistrement, formule, choix de la formule, conditions, rappels, sources et date de relecture.
- `src/components/finances/indexation-calculator.tsx` : composant client, même fonction de calcul que les tests.
- Aucune action nouvelle : le bail et la fiche se modifient par les actions existantes.

## Tests

- Unitaire : `tests/unit/biens-reperes-region.test.ts` (15 : dates, enregistrement, formule, mois des indices, formules adaptées, conditions, rappels, remarques, sources).
- Intégration : 2 de plus (champs gardés, indexation notée ; rappels d'un bien en cours, dans l'ordre, sans montant, rien pour un projet).
- Bout en bout : la ligne « Biens » vue sur Aujourd'hui ; un parcours de plus dans `finances-biens` (règle d'enregistrement, conditions, calcul 900 × 121 ÷ 110 = 990, PEB et signature notés ; accessibilité).

## Limites

- Repères, pas un avis juridique. Relus le 27/12/2026 ; rien ne rappelle de les relire.
- Les formules adaptées (facteur de correction à Bruxelles, formule wallonne des baux anciens) ne sont pas calculées.
- Les indices santé se saisissent à la main.
- Pas de garantie locative, de précompte, d'impôt sur les loyers ni de droits d'enregistrement.
- Flandre et étranger : rien.
- Le bouton « Noter ce loyer sur le bail » n'a pas été essayé de bout en bout (il dépend de la date du jour) : il est couvert par le test d'intégration.

## Reste à faire

- Échéances propres au bien (assurance, chaudière, contrôle électrique) : pas de date sur la fiche, donc pas de rappel ; à suivre par un document daté relié au bien, ou à ajouter si Alex le demande.
- Garantie locative, précompte, impôt sur les loyers : non décrits.
