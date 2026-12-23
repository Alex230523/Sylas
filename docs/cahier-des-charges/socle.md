# Socle et sécurité

| Lot | Difficulté | Urgence | État                       | Identifiant |
| --- | ---------- | ------- | -------------------------- | ----------- |
| 0   | 4/5        | 5/5     | Livré, en recette (lot 00) | `socle`     |

Le socle sur lequel tous les modules s'appuient : identité, liens universels, journaux, recherche, notifications, connecteurs, sauvegardes.

## Fonctionnalités

- Connexion par passkey (Face ID) + second facteur TOTP et codes de récupération ; sessions courtes ; connexion récente exigée pour les zones sensibles.
- Propriétaire unique : compte créé une seule fois par l'écran d'installation (jeton) ; accès d'urgence depuis la console du NAS.
- Contextes (Perso, Tigerstorm, Parasport Manager, Prêt, Volte, Homestead, Santé…) : nom, couleur, ordre, archive.
- Liens universels : n'importe quel élément relié à n'importe quel autre, avec la nature du lien lisible dans les deux sens.
- Journal d'événements (alimente notifications et automatisations) et journal d'audit en ajout seul.
- Recherche globale ⌘K : pages, commandes et éléments, sans accents, tolérante aux fautes de frappe.
- Recherche universelle (Communication V7, 12.3, 22/12/2026) : page « Rechercher » et « Poser la question » dans la palette et l'annuaire ; une question devient des filtres visibles et modifiables (sources, période, montant, factures ou réunions, état de réponse, projet existant, mots), puis seule cette recherche structurée s'exécute dans les Mails, les Messages, les Contacts et les Documents ; chaque source dit si elle a tout vérifié ; sans IA, en lecture seule.
- Notifications dans le cockpit et notifications push sur l'iPhone (PWA).
- Centre des connecteurs : état, dernière synchronisation, erreurs, « Synchroniser maintenant », catalogue des connecteurs prévus.
- Interrupteur par module ; feuille de route des 20 modules.
- Sauvegardes chiffrées hors site et test de restauration automatique ; santé du système avec alertes.

## Données et connecteurs

PostgreSQL 18 (NAS), Tailscale, Caddy, restic + Hetzner Storage Box.

## Automatisations

| Automatisation   | Déclencheur → résultat                                                                                                                                                     | Lot |
| ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --- |
| Santé du système | Connecteur en panne, sauvegarde ratée, disque presque plein → alerte immédiate sur le téléphone — **Livrée (worker, toutes les 5 minutes, alerte aux changements d'état)** | 0   |

## Liens avec les autres modules

Tous les modules : chaque module inscrit ses objets dans `items`, émet ses événements et apparaît dans la recherche.

## Notes

Détail de la livraison : [lots/LOT-00.md](../lots/LOT-00.md).

## Points ouverts

- Import des « Areas » Notion vers les contextes : à faire à la main pendant la recette.
