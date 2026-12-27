# Finances : les biens immobiliers (première étape)

- **Date** : 27 décembre 2026
- **Branche** : `claude/finances-biens-immobiliers`, partie de `main` à `8860be5`
- **Demande d'Alex** : « une partie dans Finances par rapport aux biens immobiliers (appartement, maison…) : s'il y a un problème, charges par an, contrat, combien ça rapporte, contact qui loue… Une case pour dire j'utilise ce logement. Lien avec tout ce qui a été créé. »
- **Ses réponses** : il n'a encore aucun bien (« je prépare ») ; il veut les quatre parties (fiche et bail, charges et rendement, problèmes et travaux, prêt et fiscalité) ; montants d'Actual et saisie à la main ; Bruxelles, Wallonie, étranger.
- **Décision** : [ADR 0068](../decisions/0068-biens-immobiliers.md).

## Ce qui change

- **Finances › Biens immobiliers** (`/finances/biens`, dans le menu) : la liste des biens avec, pour chacun, ce qu'il rapporte ou coûte sur une année, et le total des biens en cours à la part d'Alex. Un formulaire court ajoute un bien ; il est « à l'étude » par défaut.
- **La fiche d'un bien** (`/finances/biens/[id]`) :
  - type, rôle (propriétaire ou locataire), état, adresse, région, surface, prix, frais, valeur estimée, loyer attendu, part ;
  - **la case « J'utilise ce logement »** : l'écran montre alors un coût, pas un rendement, et renvoie vers Maison et Inventaire ;
  - **baux** : le contact qui loue (fiche des Contacts ou simple nom), dates, loyer, charges, garantie, préavis, enregistrement, état des lieux ; modifier, noter un départ, retirer ;
  - **charges par an** : par mois, trimestre ou an, refacturées ou non ;
  - **quatre chiffres** : loyers, charges, net, rendement (brut et net sur prix et frais) ;
  - **remarques** : logement vide, bail qui arrive à son terme dans six mois, terme dépassé ;
  - **documents** reliés (bail, acte) et **liens** vers n'importe quel élément (tâche, contact, événement, transaction, objet).
- **Dans le reste de SYLAS** : un bien se trouve par la recherche (⌘K) ; la fiche du locataire ou du bailleur montre le bien.

## Comment c'est fait

- Migration `202612270017_finances_biens_immobiliers` : `properties` (une ligne par élément `property`), `property_leases`, `property_charges`. Aucun accord au rôle des proches.
- `src/domains/finances/property-format.ts` (pur) et `properties.ts` (base) ; neuf actions `finances.property.*`, `finances.lease.*`, `finances.property_charge.*` ; événement `finance.property_changed` et audit `finances.property_removed`, sans adresse, nom ni montant.
- Relier un document passe par les liens universels existants (`items.link`), sans action nouvelle.

## Tests

- Unitaire : `tests/unit/biens-immobiliers.test.ts` (18 : état d'un bail, charges, année d'un bien possédé, loué, utilisé, simulé, remarques, total, schémas, politique des agents).
- Intégration : `tests/integration/biens-immobiliers.integration.ts` (10 : fiche, baux et lien avec le contact, charges, documents, retrait, actions).
- Bout en bout : `tests/e2e/finances-biens.spec.ts` (projet `finances-biens` : ajout, fiche, bail avec un contact, charge, chiffres, « j'utilise ce logement », retrait ; accessibilité des deux écrans).

## Limites

- Les montants d'une année viennent de ce qui est noté ici, pas des transactions : c'est une photo, avant impôt et avant prêt.
- Aucune règle de droit (indexation, enregistrement, garantie) : elles diffèrent selon la région et viendront avec leurs sources.
- Le patrimoine net de la page Finances ne compte pas encore les biens.
- Rien n'a été saisi par Alex : les écrans n'ont été vus qu'avec des données fictives.

## Reste à faire (même demande)

1. Problèmes et travaux (sinistre, réparation, entretien) avec tâche, coût et document.
2. Montants réels : transactions d'Actual rattachées au bien, mouvements saisis à la main.
3. Prêt, fiscalité, certificats, indexation du loyer par région.
