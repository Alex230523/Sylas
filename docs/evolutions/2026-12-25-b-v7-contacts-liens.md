# 2026-12-25 — B — Communication V7, étape 14C : opérations et proches d'une personne

Fin de C4 ([recette V7](../communication/RECETTE.md)).

## Ce qui change pour Alex

- **Fiche › Détails › Privé › Opérations de Finances** : SYLAS propose les opérations des trois dernières années où il reconnaît
  le compte noté, ou seulement le nom. Tu relies, tu écartes, tu dissocies. Le total reçu et payé se calcule sur ce qui est relié.
- **Partenaire, enfant, « qui vous a présentés »** : choisis la fiche de cette personne ; son nom y mène. Une case déclare aussi le
  lien dans « Relations ».

## Choix

- Rien n'est relié tout seul. Un compte reconnu est une preuve ; un nom ne l'est pas, et l'écran dit qui d'autre peut être concerné.
- Une opération reliée est un lien ordinaire entre éléments, le même que sur la page de l'opération. Finances ne change jamais.
- Une proposition écartée ne revient pas ; relier l'opération depuis sa page dans Finances reste possible.
- Virements internes et soldes de départ sont ignorés. Un prénom seul ne suffit pas. Module Finances éteint : rien ne s'affiche.
- L'IBAN n'entre ni dans une requête, ni dans la réponse, ni dans un journal. Aucune IA.

## Technique

- Migration `202612250949_contacts_operations_proches.sql` : une colonne et une table. Action `crm.private.operations`, connexion
  récente, fermée aux agents. Aucune dépendance.
- Tests : `contacts-rapprochement.test.ts`, `contacts-operations.integration.ts`, `v7-contacts-liens.spec.ts`.

## Ce qui reste

- Les libellés réels des banques n'ont pas été essayés : certaines n'y mettent pas l'IBAN, et seul le nom parlera.
