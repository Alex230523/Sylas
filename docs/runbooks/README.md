# Runbooks

Procédures écrites à l'avance, pour les jours calmes comme pour les jours de panne. Chaque procédure se suit dans l'ordre, commande par commande. Les commandes `docker compose` se lancent dans le dossier `deploy/` du NAS.

| Procédure                                               | Quand                                                             |
| ------------------------------------------------------- | ----------------------------------------------------------------- |
| [Installer SYLAS sur le NAS](installer-sur-le-nas.md)   | Première installation (et base de « changer de NAS »)             |
| [Mises à jour et rituel mensuel](mises-a-jour.md)       | Chaque mois, et pour déployer un lot validé                       |
| [Clés et secrets](cles-et-secrets.md)                   | Savoir où est chaque secret, le sauvegarder, le changer           |
| [Tester la restauration](tester-la-restauration.md)     | Chaque mois (automatique) et chaque trimestre (machine vierge)    |
| [Restaurer](restaurer.md)                               | Données perdues ou abîmées : revenir à une sauvegarde             |
| [Changer de NAS](changer-de-nas.md)                     | NAS mort, volé, ou remplacé                                       |
| [Téléphone perdu](telephone-perdu.md)                   | iPhone perdu, volé ou vendu                                       |
| [Accès d'urgence](acces-d-urgence.md)                   | Plus aucun moyen de se connecter ; un proche doit accéder à SYLAS |
| [Connecter Apple Calendar](connecter-apple-calendar.md) | Lot 1 : brancher iCloud et Powerchair Manager, ou réautoriser     |
| [Importer depuis Notion](importer-depuis-notion.md)     | Lot 1 : reprendre les tâches de Notion (rejouable)                |
| [Raccourci « Note dans SYLAS »](raccourci-siri.md)      | Lot 1 : capturer une tâche avec Siri ou la feuille de partage     |

Prévus avec leurs lots : renouveler un consentement bancaire (lot 4), réautoriser un compte Google ou Microsoft (lot 2).
