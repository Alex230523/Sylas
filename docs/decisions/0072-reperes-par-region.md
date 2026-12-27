# 0072 — Biens immobiliers : repères par région (enregistrement du bail, indexation du loyer)

- **Date** : 2026-12-27
- **Statut** : Acceptée (réponses d'Alex du 27 décembre 2026 : « fiscalité, certificats, indexation », biens à Bruxelles, en Wallonie ou à l'étranger)
- **Lot** : hors lot, suite des ADR [0068](0068-biens-immobiliers.md) à [0071](0071-montants-reels-d-un-bien.md)

## Contexte

Les règles d'un bail d'habitation dépendent de la région et changent. SYLAS ne doit ni inventer une règle ni la présenter comme un avis juridique, mais il peut éviter à Alex deux oublis courants : enregistrer le bail, et indexer le loyer à la bonne date avec les bons indices.

## Décision

- **Deux régions décrites : Bruxelles et la Wallonie.** Pour la Flandre et l'étranger, SYLAS ne dit rien.
- **Seuls les baux d'habitation** (résidence principale, courte durée, étudiant, colocation) d'un bien « en cours » sont concernés.
- **Chaque repère cite sa source officielle et la date de relecture** (`RULES_CHECKED_ON` dans `property-region.ts`). L'écran dit « repères, pas un avis juridique ».
- **Enregistrement** : un bail d'habitation s'enregistre dans les deux mois de sa signature, gratuitement, à la charge du bailleur ; à Bruxelles, auprès du SPF Finances et de la Région. SYLAS calcule l'échéance à partir de la **date de signature** ; sans elle, il ne donne aucun délai.
- **Indexation** : la formule de base est la même dans les deux régions — loyer de base × nouvel indice santé ÷ indice santé de départ. Le nouvel indice est celui du mois qui précède l'anniversaire de l'entrée en vigueur ; l'indice de départ, celui du mois qui précède la signature.
  - **SYLAS ne télécharge pas les indices** : Alex les relève chez Statbel et les saisit. SYLAS dit quels mois chercher et fait le calcul. L'indice de départ est gardé sur le bail une fois saisi.
  - **Conditions affichées** : bail enregistré (les deux régions) ; à Bruxelles, certificat PEB valide remis au locataire ; bail écrit qui n'exclut pas l'indexation, une fois par an, sur demande écrite (à vérifier par Alex).
  - **Formules adaptées** : à Bruxelles, un bail entré en vigueur avant le 14 octobre 2022 avec un PEB E, F ou G subit un facteur de correction ; en Wallonie, un bail commencé avant le 1er novembre 2022 avec un PEB autre que A, B ou C a un loyer et un indice de départ adaptés. **SYLAS ne calcule pas ces formules** : il montre le résultat de la formule de base comme un plafond, le dit, renvoie à la page officielle, et ne propose pas de l'enregistrer. Sans PEB noté sur un bail ancien, il dit qu'il ne sait pas.
  - **« Noter ce loyer sur le bail »** n'existe que pour la formule de base, une fois l'anniversaire arrivé. Il change le loyer en cours, garde le **loyer de base** du contrat à part, et note l'anniversaire indexé.
- **Rappels sur les écrans des biens** : enregistrement à faire ou en retard ; indexation possible, du mois qui précède l'anniversaire jusqu'à trois mois après, tant qu'elle n'est pas notée.
- **Fiche** : classe PEB, fin de validité du certificat, revenu cadastral non indexé. Le revenu cadastral est seulement gardé : aucun impôt n'est calculé.

## Sources (relues le 27 décembre 2026)

- Bruxelles, indexation : <https://be.brussels/fr/logement/location/bail-dhabitation/indexation-des-loyers> et sa page « avec facteur de correction ».
- Bruxelles, enregistrement : <https://be.brussels/fr/logement/location/bail-dhabitation/enregistrement-bail-dhabitation>.
- Wallonie, indexation : <https://wallonie.be/fr/demarches/indexer-un-loyer> (formule et définition des indices) ; limitation selon le PEB : article 26 du décret du 15 mars 2018 relatif au bail d'habitation, tel que résumé par l'Union des villes et communes de Wallonie.
- SPF Finances, enregistrement : <https://fin.belgium.be/fr/particuliers/habitation/louer-donner-location/contrat-bail> ; MyRent.
- Statbel, indice santé : <https://statbel.fgov.be/fr/themes/prix-la-consommation/indice-sante> ; calculateur de loyer : <https://statbel.fgov.be/en/rent>.

## Conséquences

- Une règle qui change demande une relecture des sources et une mise à jour de `property-region.ts` et de sa date. Rien ne le rappelle automatiquement.
- La page wallonne n'a pas pu être relue en entier par l'outil (accès automatique refusé) : ses éléments viennent de l'extrait renvoyé par la recherche et du résumé de l'UVCW.
- Les deux indices doivent être pris dans la même base chez Statbel : SYLAS le rappelle, il ne peut pas le vérifier.

## Ce qui n'est pas fait

- Garantie locative (plafonds par région), précompte immobilier, impôt sur les loyers, droits d'enregistrement à l'achat : aucune règle n'est écrite. Les plafonds de garantie trouvés ne venaient pas tous d'une page officielle.
- Facteurs de correction bruxellois et formule adaptée wallonne : non calculés.
- Flandre et étranger.

## Alternatives écartées

- **Télécharger l'indice santé** : une dépendance externe de plus pour deux chiffres par an et par bail.
- **Calculer les facteurs de correction** : un tableau par date anniversaire et par PEB, qui change ; une erreur donnerait un loyer illégal. Le calculateur officiel existe.
- **Déduire la date de signature de la date de début** : elles diffèrent souvent, et le délai légal part de la signature.
