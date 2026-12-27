# Biens immobiliers : problèmes et travaux

- **Date** : 27 décembre 2026
- **Branche** : `claude/finances-biens-problemes`, partie de `main` à `625f8c3`
- **Demande d'Alex** : pour un problème sur un bien, garder une tâche liée, le coût et qui paie, l'artisan et les échanges, les photos et documents.
- **Décision** : [ADR 0070](../decisions/0070-problemes-et-travaux-d-un-bien.md).

## Ce qui change

- **Panneau « Problèmes et travaux »** sur la fiche d'un bien : ceux à régler d'abord, avec l'état, l'artisan, qui paie et le montant ; le total de l'année (à ta charge, devis en attente, payé par d'autres) ; un formulaire court pour en noter un.
- **Page d'un problème** (`/finances/biens/[id]/problemes/[issueId]`) : état et bouton « Marquer comme réglé », quatre cartes (coût, qui paie, tâche, artisan), le suivi (sorte, dates, devis, coût final, qui paie, notes), les photos et documents (dépôt direct, ou document déjà rangé), les échanges et liens (mail, message, rendez-vous, transaction).
- **Tâche créée d'office**, terminée quand le problème est réglé, annulée s'il est retiré.
- **Liste des biens** : « 2 problèmes à régler » sous le bien concerné.
- Un problème se trouve par la recherche ; la fiche de l'artisan le montre.

## Comment c'est fait

- Migration `202612271127_finances_biens_problemes` : table `property_issues`. Aucun accord au rôle des proches.
- `src/domains/finances/property-issue-format.ts` (pur) et `property-issues.ts` ; trois actions `finances.property_issue.*` ; l'événement `finance.property_changed` gagne la partie « issue ».
- Le dépôt réutilise `POST /api/documents/coffre` puis `items.link` : aucune route de fichier nouvelle.

## Correctif des étapes précédentes

- **Fusion de deux fiches des Contacts** (`src/domains/crm/merge.ts`) : le locataire ou le bailleur d'un bail (PR #295) ne suivait pas la fiche gardée ; le bail affichait alors « non noté ». Le bail et l'artisan d'un problème suivent maintenant la fiche gardée, et reviennent si la fusion est annulée. Le test de schéma des fusions ne voyait pas la colonne du bail (son nom ne contient ni « person » ni « contact ») ; il a signalé celle du problème.

## Tests

- Unitaire : 4 de plus (montant retenu, total d'une année, âge, politique des agents).
- Intégration : 5 de plus (tâche, artisan, états, coût, ordre, refus, documents, retrait, actions, fusion de deux fiches).
- Bout en bout : un parcours de plus dans `finances-biens` (problème noté, tâche, artisan, dépôt d'un fichier, coût, réglé, retour sur le bien ; accessibilité).

## Limites

- Terminer la tâche ne règle pas le problème (voulu) : la page le signale.
- « Partagé » compte en entier à la charge d'Alex.
- Pas de vignette des photos.
- Un bien retiré laisse ouvertes les tâches de ses problèmes.
- Vu seulement avec des données fictives ; le dépôt a été essayé avec un PDF, pas avec une photo d'iPhone.

## Reste à faire (même demande)

1. Montants réels d'Actual et rappel « loyer non reçu ».
2. Rappels de fin de bail, de préavis et d'échéances du bien.
3. Fiscalité et règles par région.
