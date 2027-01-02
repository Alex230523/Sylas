# Décisions (ADR)

Une fiche par choix structurant, pour savoir dans dix ans **pourquoi** SYLAS est construit ainsi. Une décision n'est jamais effacée : si elle change, une nouvelle fiche la remplace et l'ancienne passe au statut « Remplacée par NNNN ».

| N°   | Décision                                                                                                                                      | Statut                             |
| ---- | --------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------- |
| 0001 | [Même stack et même méthode que Powerchair Manager](0001-stack-et-methode.md)                                                                 | Acceptée                           |
| 0002 | [Un cœur indépendant de Next.js](0002-coeur-independant.md)                                                                                   | Complétée par 0045                 |
| 0003 | [PostgreSQL 18 sans ORM, migrations SQL numérotées](0003-postgresql-sans-orm.md)                                                              | Acceptée                           |
| 0004 | [Éléments universels, liens et contextes](0004-elements-et-liens.md)                                                                          | Complétée par 0046                 |
| 0005 | [Journal d'événements et journal d'audit](0005-journal-d-evenements.md)                                                                       | Acceptée                           |
| 0006 | [Connecteurs : le NAS va chercher, un cadre commun](0006-connecteurs.md)                                                                      | Acceptée                           |
| 0007 | [Secrets hors de Git, chiffrement des champs sensibles](0007-secrets-et-chiffrement.md)                                                       | Acceptée                           |
| 0008 | [Authentification : propriétaire unique, passkey + TOTP](0008-authentification.md)                                                            | Complétée par 0046                 |
| 0009 | [Hébergement sur le NAS, accès uniquement par Tailscale](0009-hebergement-nas-tailscale.md)                                                   | Remplacée en partie par 0043       |
| 0010 | [Sauvegardes 3-2-1 avec test de restauration automatique](0010-sauvegardes.md)                                                                | Complétée par 0043                 |
| 0011 | [PWA et notifications Web Push plutôt qu'une app native](0011-pwa-et-notifications.md)                                                        | Remplacée en partie par 0049       |
| 0012 | [Design system HUD sans bibliothèque d'interface](0012-interface-hud.md)                                                                      | Remplacée en partie par 0036       |
| 0013 | [Trois niveaux de tests, bases jetables, passkey virtuelle](0013-strategie-de-tests.md)                                                       | Acceptée                           |
| 0014 | [Agenda synchronisé dans les deux sens avec Apple Calendar](0014-agenda-deux-sens.md)                                                         | Acceptée                           |
| 0015 | [Jetons de capture pour les Raccourcis iOS](0015-jetons-de-capture.md)                                                                        | Complétée par 0047                 |
| 0016 | [Import Notion par l'API, en lecture seule et rejouable](0016-import-notion.md)                                                               | Acceptée                           |
| 0017 | [Claude par l'API, derrière une passerelle unique](0017-ia-claude.md)                                                                         | Remplacée en partie par 0044, 0048 |
| 0018 | [Mails : API Gmail et Microsoft Graph, archive locale, tri sans outil](0018-mails.md)                                                         | Acceptée                           |
| 0019 | [L'assistant lit et propose ; Alex valide](0019-assistant.md)                                                                                 | Complétée par 0050                 |
| 0020 | [Centre d'automatisations : règles en code, état en base](0020-automatisations.md)                                                            | Acceptée                           |
| 0021 | [Le contrat SYLAS : une petite API que chaque application expose](0021-contrat-sylas.md)                                                      | Acceptée                           |
| 0022 | [La voix de SYLAS : celle du navigateur sur le Mac, Siri sur l'iPhone](0022-voix-gratuites.md)                                                | Acceptée                           |
| 0023 | [Contacts iCloud synchronisés dans les deux sens, CRM propre à SYLAS](0023-contacts-deux-sens.md)                                             | Acceptée                           |
| 0024 | [Santé : tout chiffré, rien en clair hors de la zone santé, rien chez Claude](0024-sante-chiffree.md)                                         | Acceptée                           |
| 0025 | [Documents : un coffre chiffré dans SYLAS, Paperless-ngx pour le reste](0025-documents-coffre-et-paperless.md)                                | Acceptée                           |
| 0026 | [Finances : Actual Budget tient les comptes, SYLAS lit et n'écrit que les catégories](0026-finances-actual-budget.md)                         | Acceptée                           |
| 0027 | [Classement des transactions : Claude pose seul quand il est sûr, propose sinon](0027-classement-par-claude.md)                               | Acceptée                           |
| 0028 | [Sport : Apple Santé tient le journal des séances, Strava est seulement affiché](0028-sport-apple-sante-et-strava.md)                         | Acceptée                           |
| 0029 | [Journal et habitudes : la journée notée par SYLAS, les mots d'Alex chiffrés](0029-journal-et-habitudes.md)                                   | Acceptée                           |
| 0030 | [Voyages : les photos restent dans Immich, la carte vit sur le NAS](0030-voyages-immich-et-carte.md)                                          | Acceptée                           |
| 0031 | [Hall of Fame : les trophées se gagnent seuls, les réservations se rangent d'un clic](0031-hall-of-fame.md)                                   | Acceptée                           |
| 0032 | [Notes : un éditeur à blocs revalidé par le serveur, une recherche par le sens qui reste sur le NAS](0032-notes-blocs-et-recherche-locale.md) | Acceptée                           |
| 0033 | [Homestead : des espaces croisés avec les systèmes vitaux, des annonces lues sans outil](0033-homestead.md)                                   | Acceptée                           |
| 0034 | [Inventaire : l'ISBN chez Open Library, le scan dans le navigateur, la liste pour l'assurance imprimée](0034-inventaire.md)                   | Acceptée                           |
| 0035 | [Maison et Streameo : Home Assistant sur le NAS, rien n'ouvre la maison, Streameo envoie ses lectures](0035-maison-et-streameo.md)            | Acceptée                           |
| 0036 | [Thème « clair et calme » à la place du cockpit HUD sombre](0036-theme-clair-et-calme.md)                                                     | Remplacée en partie par 0056       |
| 0037 | [Plan 3D du Homestead : Three.js chargé à part, le plan relié aux espaces, des réseaux estimés puis mesurés](0037-plan-3d-du-homestead.md)    | Acceptée                           |
| 0038 | [Trouvailles du Homestead : un seul endroit, trois façons d'ajouter, Claude propose et Alex range](0038-trouvailles-du-homestead.md)          | Acceptée                           |
| 0039 | [Bibliothèque en 3D : deux maisons, des meubles à vraies mesures, une place par livre](0039-bibliotheque-3d.md)                               | Acceptée                           |
| 0040 | [Objets dans les meubles, catégories à deux niveaux, déménagement carton par carton](0040-objets-meubles-demenagement.md)                     | Acceptée                           |
| 0041 | [Graphe des notes, sans bibliothèque](0041-graphe-des-notes.md)                                                                               | Acceptée                           |
| 0042 | [Petits graphiques en SVG, sans bibliothèque](0042-graphiques-sans-bibliotheque.md)                                                           | Acceptée                           |
| 0043 | [Profils de déploiement : SYLAS sans NAS d'abord, le NAS ensuite](0043-profils-de-deploiement.md)                                             | Acceptée (lot 14)                  |
| 0044 | [Budget en euros, plafond strict, réservation avant chaque appel à l'IA](0044-budget-en-euros.md)                                             | Acceptée                           |
| 0045 | [Une couche d'actions, seule porte vers les données](0045-couche-d-actions.md)                                                                | Acceptée (lot 15)                  |
| 0046 | [Membres invités et espaces partagés](0046-membres-et-espaces-partages.md)                                                                    | Acceptée (lot 16)                  |
| 0047 | [Passerelle des agents, MCP local d'abord, Dot après un essai réel](0047-passerelle-des-agents.md)                                            | Acceptée (lot 17)                  |
| 0048 | [IA multifournisseur et politique des données](0048-ia-multifournisseur.md)                                                                   | Acceptée (lot 18)                  |
| 0049 | [Hors ligne, version 1 : tâches, agenda, notes](0049-hors-ligne-v1.md)                                                                        | Acceptée (lot 19)                  |
| 0050 | [Matrice d'autonomie de l'IA, appliquée par le serveur](0050-matrice-d-autonomie.md)                                                          | Acceptée (lot 17)                  |
| 0051 | [Le dépôt de code est public](0051-depot-public.md)                                                                                           | Acceptée                           |
| 0052 | [Documents lus par Claude, à partir du texte extrait sur place](0052-documents-lus-par-claude.md)                                             | Acceptée                           |
| 0053 | [Connexion récente : 30 minutes au lieu de 10](0053-connexion-recente-30-minutes.md)                                                          | Acceptée                           |
| 0054 | [Noms de migrations horodatés ; les migrations Messages gardent leur nom](0054-noms-de-migrations-horodates.md)                               | Acceptée                           |
| 0055 | [Contrats de couverture lus sur place, sans IA](0055-couvertures-lues-sur-place.md)                                                           | Acceptée                           |
| 0056 | [Thème givré, mode sombre et rail compact](0056-theme-givre-et-rail.md)                                                                       | Remplacée en partie par 0057       |
| 0057 | [Style Givre : des cartes en verre, plus de grand cadre](0057-style-givre.md)                                                                 | Acceptée                           |
| 0058 | [Mesures de santé : des observations à leur heure](0058-observations-de-sante.md)                                                             | Acceptée                           |
| 0059 | [Maison : l'historique des capteurs d'ambiance qu'Alex choisit](0059-historique-des-capteurs.md)                                              | Acceptée                           |
| 0060 | [Santé : rapprocher les nuits et l'air de la chambre, sans rien stocker](0060-nuits-et-air-de-la-chambre.md)                                  | Acceptée                           |
| 0061 | [Santé : un rapport de suivi calculé sur place, que seul Alex emporte](0061-rapport-de-suivi.md)                                              | Acceptée                           |
| 0062 | [Santé : la fréquence cardiaque gardée comme une mesure du jour](0062-frequence-cardiaque-du-jour.md)                                         | Acceptée                           |
| 0063 | [Santé : les nuits d'un capteur coupées en deux moitiés, sans seuil](0063-deux-moities-de-nuits.md)                                           | Acceptée                           |
| 0064 | [Santé : les lendemains de séance face aux autres jours](0064-seances-et-recuperation.md)                                                     | Acceptée                           |
| 0065 | [Santé : la source qui fait foi pour la valeur d'un jour](0065-source-qui-fait-foi.md)                                                        | Acceptée                           |
| 0066 | [Transcription des vocaux : whisper.cpp sur la machine de SYLAS](0066-transcription-locale-des-vocaux.md)                                     | Acceptée                           |
| 0067 | [Traduction des messages : le moteur de Firefox sur la machine de SYLAS](0067-traduction-locale-des-messages.md)                              | Acceptée                           |
| 0068 | [Finances : les biens immobiliers](0068-biens-immobiliers.md)                                                                                 | Acceptée                           |
| 0069 | [Biens immobiliers : prêt, simulateur d'achat, patrimoine](0069-pret-et-simulateur-d-achat.md)                                                | Acceptée                           |
| 0070 | [Biens immobiliers : problèmes et travaux](0070-problemes-et-travaux-d-un-bien.md)                                                            | Acceptée                           |
| 0071 | [Biens immobiliers : montants réels et loyer qui ne se voit pas](0071-montants-reels-d-un-bien.md)                                            | Acceptée                           |
| 0072 | [Biens immobiliers : repères par région](0072-reperes-par-region.md)                                                                          | Acceptée                           |
| 0073 | [Biens immobiliers : rappels sur la page Aujourd'hui](0073-rappels-des-biens-sur-aujourdhui.md)                                               | Acceptée                           |
| 0074 | [Objectifs réunis : un module « Objectifs », le Hall of Fame en dernier onglet](0074-objectifs-reunis.md)                                     | Acceptée                           |
| 0075 | [Objectifs › Apprendre : compétences et domaines, plan et temps passé](0075-apprendre.md)                                                     | Acceptée                           |
| 0076 | [Objectifs › Carrière : un cadre par projet et un cadre « Mon emploi »](0076-objectifs-de-carriere.md)                                        | Acceptée                           |
| 0077 | [Objectifs › Finance : épargne, apport, patrimoine net, budget](0077-objectifs-de-finance.md)                                                 | Acceptée                           |
| 0078 | [Objectifs › Pilotage : rythme, prochaine action, bilan du mois](0078-pilotage-des-objectifs.md)                                              | Acceptée                           |
| 0079 | [Conseil sport par IA : une catégorie « Sport et forme », éteinte par défaut](0079-conseil-sport-par-ia.md)                                   | Acceptée                           |
| 0080 | [Listes de courses par magasin, « à ranger », et lien avec l'agenda](0080-listes-de-courses-par-magasin.md)                                   | Acceptée                           |
| 0081 | [La wishlist partagée par un lien, sans compte : une seule adresse ouverte](0081-wishlist-par-un-lien-public.md)                              | Acceptée                           |
| 0082 | [Conseil sport par IA : le cardio et les notes de séance partent aussi, bilan du mois](0082-conseil-sport-cardio-notes-bilan-du-mois.md)      | Acceptée (amende 0079)             |
| 0083 | [Conseil sport par IA : réécrit seul après chaque séance](0083-conseil-sport-reecrit-apres-chaque-seance.md)                                  | Acceptée (amende 0079)             |
| 0084 | [Veille légale : un contrôle chaque janvier, par une tâche planifiée de Claude](0084-veille-legale-de-janvier.md)                             | Acceptée                           |
| 0085 | [Trajets et lieux : dans l'Agenda, mesurés par l'iPhone, Google plus tard](0085-trajets-et-lieux-dans-agenda.md)                              | Acceptée                           |
| 0086 | [Itinéraires Google : une clé branchée par Alex, un quota, des estimations à la demande](0086-itineraires-google-avec-quota.md)               | Acceptée                           |

Nouvelle fiche : copier [0000-modele.md](0000-modele.md), prendre le numéro suivant, l'ajouter à ce tableau dans la même pull request que le code concerné.
