# Importer les relevés Wise et Trade Republic dans Actual Budget

Quand : une fois par mois (ou avant de faire les comptes), pour les comptes que la banque en ligne d'Actual (Enable Banking) ne lit pas. Décision d'Alex (17 décembre 2026) : ces relevés vont **dans Actual**, comme ses autres comptes ; SYLAS les lit ensuite dans Finances, sans rien faire de plus.

Ni Wise ni Trade Republic n'ouvrent une API à un particulier belge (fiches du [cahier des intégrations](../cahier-des-charges/integrations.md)) : on passe par leurs exports, et par l'import de fichiers d'Actual, qui reconnaît CSV, QIF, OFX, QFX et CAMT et évite les doublons au réimport ([documentation d'Actual](https://actualbudget.org/docs/transactions/importing)).

## Une fois : créer les comptes dans Actual

Dans Actual (sur le NAS ou le Mac) → **Ajouter un compte** → **Créer un compte local** :

- `Wise EUR` (un compte par devise que tu utilises), **dans le budget** ;
- `Trade Republic — espèces`, **hors budget** si c'est de l'épargne et de l'investissement, dans le budget si tu y dépenses.

Les positions en actions et ETF ne sont pas des transactions de budget : Actual ne suit que l'argent. Les achats et ventes de titres apparaissent comme des sorties et des entrées du compte espèces.

## Wise

1. Sur wise.com (le site, pas l'app : l'app ne propose que PDF, CSV et XLSX) : ta photo → **Relevés et rapports** → **Relevé** → la devise, la période (365 jours au plus), le format **CAMT.053**, puis ton mot de passe.
2. Dans Actual : le compte `Wise EUR` → **Importer** → choisir le fichier. Le CAMT porte un identifiant par opération : un second import du même mois ne crée aucun doublon.
3. À défaut de CAMT : le format **CSV** fonctionne aussi. À l'import, associer la date, le montant et le bénéficiaire ; vérifier l'aperçu de la date.

## Trade Republic

1. Dans l'app Trade Republic : l'export des transactions en **CSV** (ajouté en avril 2026, depuis le profil ; l'emplacement exact peut changer d'une version de l'app à l'autre). Il contient aussi les quantités, prix et frais des titres.
2. Dans Actual : le compte `Trade Republic — espèces` → **Importer** → le fichier CSV. Associer la date, le montant (une seule colonne, ou « entrées et sorties séparées » selon l'export) et le libellé en bénéficiaire. Vérifier l'aperçu de la date et le signe des montants (« Inverser le montant » au besoin).
3. Actual retrouve les opérations déjà importées (même date, même montant, bénéficiaire proche) : réimporter un mois qui chevauche le précédent est sans risque.

## Vérifier

- Dans Actual : le solde du compte correspond à celui de Wise ou de Trade Republic à la date du relevé.
- Dans SYLAS, **Finances** : les opérations apparaissent au passage suivant du connecteur Actual (toutes les heures, ou « Synchroniser maintenant » dans Connecteurs), à classer comme les autres.

Les fichiers téléchargés contiennent tes opérations : supprime-les après l'import (ils ne sont pas utiles à SYLAS).
