# Budget de SYLAS

Ce que SYLAS coûte par mois, en euros TTC, contre un plafond strict de 10 € qui couvre l'hébergement, le stockage, les abonnements **et** l'IA (Masterplan 2.0, §6 ; [ADR 0044](../decisions/0044-budget-en-euros.md)). Livré au lot 13 ; les vues par agent et par automatisation viennent au lot 17.

## Règles

- **Plafond global** : 10 € par défaut, réglable. Il est strict : un coût fixe plus cher réduit d'autant ce que l'IA peut dépenser.
- **Plafond de l'IA** : le plus petit de sa part (2,50 € par défaut) et de ce que laissent les coûts fixes. Des coûts fixes au-dessus du plafond arrêtent l'IA.
- **Conversion** : l'API est facturée en dollars ; coût en euros = coût en dollars × euros pour un dollar × (1 + TVA). Par défaut 1 € le dollar (prudent) et 21 % de TVA. Le coût de chaque appel est figé en euros au moment de l'appel.
- **Réservation** : le pire coût d'un appel est réservé sous verrou avant l'appel ; le coût réel le remplace ensuite. Deux appels simultanés ne dépassent jamais le plafond ensemble.
- **Prix des modèles** : en base, relevés sur la page officielle du fournisseur, modifiables sans toucher au code.
- **Rien de simulé** : la page ne montre que des mesures (journal des appels) et ce qu'Alex a saisi (coûts fixes).

## Écran : Réglages › Budget

| Bloc             | Ce qu'il montre ou permet                                                                                                       |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| Ce mois-ci       | Engagé (coûts fixes + IA) sur le plafond, IA sur son plafond, montant retenu par les appels en cours, projection de fin de mois |
| Plafonds         | Plafond global, part de l'IA, euros pour un dollar, TVA de l'IA                                                                 |
| Coûts fixes      | Nom, sorte (hébergement, stockage, domaine, abonnement, autre), montant mensuel TTC ; suspendre, supprimer                      |
| IA par usage     | Appels et coût en euros par usage (tri, briefing, assistant…)                                                                   |
| Prix des modèles | Prix de base de chaque modèle, en dollars par million de jetons, avec la date du relevé                                         |

## Configuration recommandée (audit du 15/12/2026)

| Poste                                                      | Par mois, TTC |
| ---------------------------------------------------------- | ------------- |
| Serveur Hetzner CX23 (à partir du lot 14, usage quotidien) | 7,25 €        |
| Sauvegarde sur Google Drive                                | 0 €           |
| IA (plafond)                                               | 2,50 €        |
| **Total**                                                  | **9,75 €**    |

Tant que SYLAS tourne sur le Mac (recettes du lot 14), seul le coût de l'IA compte.

## Événements et audit

`budget.settings_updated` (les champs changés), `budget.fixed_cost_changed` (action, sorte), `ai.prices_updated` (le modèle) : jamais un montant ni un fournisseur dans l'événement ; l'audit garde les valeurs des réglages.

## Critères de recette

Voir [VERIFICATION-13.md](../recette/VERIFICATION-13.md).
