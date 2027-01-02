# Runbooks

Procédures écrites à l'avance, pour les jours calmes comme pour les jours de panne. Chaque procédure se suit dans l'ordre, commande par commande. Les commandes `docker compose` se lancent dans le dossier `deploy/` du NAS.

Lot 17 : l'[essai réel de Dot](essai-de-dot.md) vérifie si Dot (ChatGPT) utilise un connecteur MCP personnel, sans brancher SYLAS, et dit ce qui se décide ensuite.

Lot 19 : [Hors ligne](hors-ligne.md) — vérifier la copie de l'appareil en mode Avion, débloquer une modification en attente, trancher un conflit, effacer la copie.

| Procédure                                                              | Quand                                                                                                      |
| ---------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| [Installer SYLAS sur le Mac](installer-sur-le-mac.md)                  | Lot 14 : premier hôte, en local sur le Mac (profil local)                                                  |
| [Installer SYLAS sur un serveur](installer-sur-un-serveur.md)          | Lot 14 : Hetzner CX23, sans port ouvert (profil Cloud-lite)                                                |
| [Installer SYLAS sur le NAS](installer-sur-le-nas.md)                  | Hôte final (et base de « changer d'hôte »)                                                                 |
| [Sauvegarde sur Google Drive](sauvegarde-google-drive.md)              | Lot 14 : client OAuth, `rclone config`, secret `rclone_config`                                             |
| [Mises à jour et rituel mensuel](mises-a-jour.md)                      | Chaque mois, et pour déployer un lot validé                                                                |
| [Vérifier la version servie](verifier-la-version.md)                   | Après une mise à jour, ou quand un écran ne montre pas ce qui a été fusionné (lecture seule)               |
| [Clés et secrets](cles-et-secrets.md)                                  | Savoir où est chaque secret, le sauvegarder, le changer                                                    |
| [Tester la restauration](tester-la-restauration.md)                    | Chaque mois (automatique) et chaque trimestre (machine vierge)                                             |
| [Docker bloqué, SYLAS ne répond plus](docker-bloque.md)                | La page ne se charge plus : relancer sans changer de version                                               |
| [Restaurer](restaurer.md)                                              | Données perdues ou abîmées : revenir à une sauvegarde (SYLAS, Paperless, Actual, Immich, Home Assistant)   |
| [Changer d'hôte](changer-d-hote.md)                                    | Passer du Mac au serveur puis au NAS, ou remplacer une machine morte ou volée                              |
| [Téléphone perdu](telephone-perdu.md)                                  | iPhone perdu, volé ou vendu                                                                                |
| [Accès d'urgence](acces-d-urgence.md)                                  | Plus aucun moyen de se connecter ; un proche doit accéder à SYLAS                                          |
| [Connecter Apple Calendar](connecter-apple-calendar.md)                | Lot 1 : brancher iCloud et Parasport Manager, ou réautoriser                                               |
| [Importer depuis Notion](importer-depuis-notion.md)                    | Lot 1 : tâches ; lot 5 : habitudes ; lot 7 : notes, citations, Homestead ; lot 8 : bibliothèque, wishlist  |
| [Importer l'archive Strava](importer-archive-strava.md)                | Section Trek : les randonnées d'avant SYLAS, avec leurs traces                                             |
| [Raccourci « Note dans SYLAS »](raccourci-siri.md)                     | Lot 1 : capturer une tâche avec Siri ou la feuille de partage                                              |
| [Clé Claude et plafond de dépense](cle-claude-et-budget.md)            | Lot 2 : donner une clé à SYLAS, changer de clé, plafond atteint, jeu de test du tri                        |
| [Brancher Gmail et le Workspace de Prêt](brancher-gmail.md)            | Lot 2 : application Google, autorisation du Workspace, boîtes Google, réautoriser                          |
| [Brancher Outlook](brancher-outlook.md)                                | Lot 2 : application Microsoft, boîte Outlook perso, renouveler le secret (24 mois)                         |
| [« Dis Siri, SYLAS »](siri-assistant.md)                               | Lot 2 : poser une question à l'assistant depuis l'iPhone                                                   |
| [Brancher une application au méga hub](brancher-une-app.md)            | Lot 2 : Parasport Manager, Prêt, Volte (contrat SYLAS) et GitHub                                           |
| [Brancher les contacts iCloud](brancher-les-contacts-icloud.md)        | Lot 3 : contacts dans les deux sens, réautoriser, conflits                                                 |
| [Installer Paperless-ngx](installer-paperless.md)                      | Lot 3 : profil « documents », jeton de SYLAS, Raccourci « Range ce ticket », mise à jour                   |
| [Ouvrir la wishlist sur Internet](ouvrir-la-wishlist.md)               | ADR 0081 : Funnel sur un port à part, relais qui ne laisse passer que la wishlist, vérification, fermeture |
| [Installer Actual Budget](installer-actual-budget.md)                  | Lot 4 : profil « finances », budgets, Enable Banking, brancher SYLAS, mise à jour                          |
| [Renouveler un accès bancaire](renouveler-un-consentement-bancaire.md) | Lot 4 : tous les 90 jours au plus, ou quand Actual demande de relier un compte                             |
| [Brancher Apple Santé](brancher-apple-sante.md)                        | Lot 5 : Health Auto Export, séances et mesures vers SYLAS, jeton « Apple Santé »                           |
| [Raccourci « Arrivée à la Basic-Fit »](raccourci-basic-fit.md)         | Lot 5 : la séance du jour préparée en arrivant à la salle, jeton « Sport »                                 |
| [Bouton physique d'un consommable](bouton-consommable.md)              | Inventaire : un bouton connecté ou une étiquette NFC retire 1, jeton « Consommables »                      |
| [Raccourcis « je pars » et « j'arrive »](raccourci-trajets.md)         | Agenda › Trajets et lieux : l'iPhone mesure les trajets entre les lieux fréquents, jeton « Trajets »       |
| [Brancher les itinéraires Google](itineraires-google.md)               | Agenda › Trajets et lieux : créer la clé de l'API Routes, la restreindre, la brancher avec un quota        |
| [Brancher Strava](brancher-strava.md)                                  | Lot 5 : application Strava d'Alex, affichage seulement, débrancher                                         |
| [Installer Immich](installer-immich.md)                                | Lot 6 : profil « photos », sauvegarde de l'iPhone, clé de SYLAS, mise à jour                               |
| [Passer Immich à la version 4](immich-version-4.md)                    | Une seule fois, avant de déployer la version 4 : copie, mise à jour, vérifications, retour en arrière      |
| [Carte sur le NAS](carte-sur-le-nas.md)                                | Lot 6 : fond de carte hors ligne (PMTiles), polices et icônes, rafraîchir chaque année                     |
| [Importer ses exports Pin Traveler](importer-pin-traveler.md)          | Atlas : premier import, confirmations, réimport, annulation d'un lot                                       |
| [Recherche par le sens](recherche-par-le-sens.md)                      | Lot 7 : profil « notes », service d'empreintes local, vérifier, mise à jour                                |
| [Transcription des vocaux](transcription-des-vocaux.md)                | V7 : profil « vocaux », moteur local sans Internet, mesurer, changer de modèle, couper                     |
| [Traduction des messages](traduction-des-messages.md)                  | V7 : profil « traduction », traducteur local sans Internet, essayer, couper                                |
| [Raccourci « Mémo pour SYLAS »](raccourci-memo.md)                     | Lot 7 : dicter un mémo après une réunion, jeton « Notes », compte rendu                                    |
| [Installer Home Assistant](installer-home-assistant.md)                | Lot 9 : profil « maison », pièces et scènes, jeton de SYLAS, réponse automatique, mise à jour              |
| [Ajouter un appareil connecté](ajouter-un-appareil-connecte.md)        | Un appareil dans Home Assistant, puis relié à l'électricité ou à l'eau du plan sans taper d'identifiant    |
| [Brancher Streameo](brancher-streameo.md)                              | Lot 9 : jeton « Streameo », adresse, vérifier la reprise et la soirée                                      |
| [Brancher Claude](brancher-claude.md)                                  | Lot 17 : agent, extension Claude Desktop, commande Claude Code, vérifier, arrêter                          |
| [Un modèle local avec Ollama](modele-local-ollama.md)                  | Lot 18 : installer Ollama sur le Mac, le brancher, évaluer le tri, choisir le modèle d'un usage            |
| [Inviter un proche](inviter-un-proche.md)                              | Lot 16 : place dans Tailscale, lien d'invitation SYLAS, passkey et second facteur, retirer un accès        |
