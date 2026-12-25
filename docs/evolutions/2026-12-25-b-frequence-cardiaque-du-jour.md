# Santé : la fréquence cardiaque du jour (lot A)

- **Date** : 25 décembre 2026
- **Branche** : `claude/sante-frequence-cardiaque`, partie de `main` à `ed3cfa4`
- **Demande d'Alex** : « 1 oui » le 25 décembre 2026 (garder par jour le plus bas, la moyenne et le plus haut). Décision : [ADR 0062](../decisions/0062-frequence-cardiaque-du-jour.md).
- **Migration** : `202612251125_sante_frequence_cardiaque` (une sorte de plus acceptée par `health_metrics` ; aucune donnée touchée). Renommée le 25/12 : fusionnée à la même minute que `202612250949_contacts_operations_proches`, les deux portaient le même numéro et le migrateur refusait de démarrer ; elle n'avait été appliquée nulle part.

## Ce qui change

- **Réception d'Apple Santé** : la mesure `heart_rate` de Health Auto Export est gardée, une valeur par jour : le plus bas, la moyenne, le plus haut, chiffrés. Avant, elle était comptée comme « non gardée ».
- **Santé › Mesures** : courbe « Fréquence cardiaque, moyenne du jour », ligne de comparaison à la période d'avant, colonne « Fréquence cardiaque » (plus bas – plus haut, moyenne) dans les 30 derniers jours.
- **Réglages › Sport** : la fréquence cardiaque apparaît dans la liste des mesures reçues (jours et dernier jour, sans valeur).
- La forme du jour ne change pas. Aucun seuil, aucune zone, aucun avis.

## À faire par Alex

- Dans Health Auto Export, cocher **Heart Rate** dans l'automatisation des mesures (runbook `brancher-apple-sante.md`).

## Tests

- Unitaire : `tests/unit/sante-frequence-cardiaque.test.ts` (5 : journée agrégée, points par heure, échantillons, points écartés et unité inconnue, écriture).
- Intégration : `tests/integration/sante-observations.integration.ts` (reçue, chiffrée, remplacée au renvoi).
- Bout en bout : `tests/e2e/lot-05.spec.ts` (colonne, cellule et courbe dans Santé › Mesures).

## Limites

- **Jamais vue sur un envoi réel** : le format `Min` / `Avg` / `Max` vient de la documentation de Health Auto Export. Un envoi qui ne lui ressemble pas serait compté « non gardé », rien de faux ne serait écrit.
- Moyenne de moyennes quand il y a plusieurs points par jour.
- Pas dans le rapport de suivi, pas de courbe à l'intérieur d'une journée.
