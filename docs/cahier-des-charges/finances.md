# Finances

| Lot | Difficulté | Urgence | État    | Identifiant |
| --- | ---------- | ------- | ------- | ----------- |
| 4   | 4/5        | 3/5     | À venir | `finances`  |

Les transactions arrivent seules, l'IA les classe, Alex valide en un quart d'heure par semaine. Le budget vit dans Actual Budget.

## Fonctionnalités

- Comptes perso et ASBL (un budget par entité : perso, Tigerstorm, Prêt, Volte).
- Catégorisation automatique (contexte perso/ASBL), apprise des corrections.
- Abonnements et hausses de prix.
- Objectifs d'épargne, patrimoine net mensuel.
- Factures rapprochées des transactions.
- Revue mensuelle guidée, rappels fiscaux belges.

## Données et connecteurs

Actual Budget (`@actual-app/api`), Enable Banking (PSD2, mode restreint), exports CSV/QIF/OFX/QFX/CAMT, exports courtiers.

## Automatisations

| Automatisation              | Déclencheur → résultat                                                                                                       | Lot |
| --------------------------- | ---------------------------------------------------------------------------------------------------------------------------- | --- |
| Budgets synchronisés        | Nouvelle transaction dans Actual Budget → copiée dans SYLAS et reliée au voyage, à l'objet ou à la phase Homestead concernés | 4   |
| Catégorisation des dépenses | Nouvelle transaction → catégorie et contexte proposés ; SYLAS apprend des corrections                                        | 4   |
| Abonnements et hausses      | Paiement récurrent détecté → liste des abonnements ; alerte si le montant augmente ou si un essai gratuit se termine         | 4   |

## Éléments

Types inscrits dans la table `items` (catalogue `src/lib/items/kinds.ts`) : `transaction` (Transaction), `subscription` (Abonnement).

## Liens avec les autres modules

Voyages, Inventaire, Homestead, Documents, Méga hub.

## Notes

Zone sensible : connexion récente exigée ; IBAN et numéros de carte jamais envoyés à Claude.

## Points ouverts

- Coût du mode restreint d'Enable Banking et couverture de toutes les banques d'Alex.
- Consentement bancaire à renouveler environ tous les 180 jours (runbook à écrire au lot 4).

## Contrat du module (à compléter au début de son lot)

Tables, événements émis et écoutés, écrans, connecteurs, tests et critères de recette — voir [src/domains/README.md](../../src/domains/README.md).
