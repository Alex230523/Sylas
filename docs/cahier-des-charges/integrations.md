# Intégrations : fiche d'évaluation et statuts

Une fiche par service, à remplir **avant** d'écrire un connecteur (Masterplan 2.0, §18). Une entrée de ce catalogue n'est jamais une intégration qui marche : seul le statut le dit.

## Statuts

| Statut                                   | Veut dire                                                                |
| ---------------------------------------- | ------------------------------------------------------------------------ |
| Opérationnel et testé                    | Branché sur le vrai compte d'Alex et vérifié par une recette signée      |
| Implémenté, à tester avec un compte réel | Code et tests contre un faux service ; jamais essayé avec un vrai compte |
| Partiellement implémenté                 | Une partie seulement (lecture sans écriture, import sans synchro…)       |
| Prévu                                    | Dans la feuille de route, pas de code                                    |
| Bloqué                                   | Une condition manque (accès, abonnement, réponse du fournisseur)         |
| Non réalisable actuellement              | Pas d'API ni de moyen permis par les conditions d'utilisation            |

## Modèle de fiche

| Champ                    | À remplir                                                                         |
| ------------------------ | --------------------------------------------------------------------------------- |
| Faisabilité, méthode     | API officielle, protocole standard, OAuth, webhook, import, Raccourci, navigateur |
| Lecture / écriture       | Ce que SYLAS lit, ce qu'il écrit                                                  |
| Authentification, droits | Type, portées demandées, durée de validité, renouvellement                        |
| Limites                  | Débit, volume, ce que l'API ne donne pas                                          |
| Coût                     | En euros par mois, abonnement compris                                             |
| Conditions d'utilisation | Ce qui est permis, restrictions sur l'IA                                          |
| Source de vérité         | Le service ou SYLAS ; jamais les deux pour la même donnée                         |
| Statut                   | Un des six ci-dessus, avec la date                                                |

Sources officielles seulement ; une hypothèse est écrite comme telle.

## Intégrations existantes (15/12/2026)

| Service                          | Méthode                                | Lecture / écriture                                 | Source de vérité          | Statut                                   |
| -------------------------------- | -------------------------------------- | -------------------------------------------------- | ------------------------- | ---------------------------------------- |
| Apple Calendar (iCloud)          | CalDAV                                 | Les deux sens, sur action d'Alex                   | Apple Calendar            | Implémenté, à tester avec un compte réel |
| Contacts iCloud                  | CardDAV                                | Les deux sens, sur action d'Alex                   | iCloud                    | Implémenté, à tester avec un compte réel |
| Gmail, Google Workspace          | API Gmail, OAuth                       | Lecture, envoi après clic                          | Gmail                     | Implémenté, à tester avec un compte réel |
| Outlook                          | Microsoft Graph, OAuth                 | Lecture, envoi après clic                          | Outlook                   | Implémenté, à tester avec un compte réel |
| Apple Santé                      | Health Auto Export (envoi vers SYLAS)  | Ajout seulement                                    | Apple Santé               | Implémenté, à tester avec un compte réel |
| Strava                           | API, OAuth                             | Lecture, affichage seulement                       | Strava                    | Implémenté, à tester avec un compte réel |
| Actual Budget (+ Enable Banking) | API HTTP et `@actual-app/api`          | Lecture ; écriture de la catégorie                 | Actual Budget             | Implémenté, à tester avec un compte réel |
| Paperless-ngx                    | API REST                               | Lecture, dépôt                                     | Paperless-ngx             | Implémenté, à tester avec un compte réel |
| Immich                           | API REST, clé limitée                  | Lecture                                            | Immich                    | Implémenté, à tester avec un compte réel |
| Home Assistant                   | API REST, jeton                        | Lecture ; gestes bornés                            | Home Assistant            | Implémenté, à tester avec un compte réel |
| Open Library                     | API publique                           | Lecture                                            | SYLAS (copie de la fiche) | Implémenté, à tester avec un compte réel |
| Parasport Manager, Prêt, Volte   | Contrat SYLAS v1.0                     | Lecture ; fermeture d'une tâche si l'app la permet | L'application             | Implémenté, à tester avec un compte réel |
| Streameo                         | Contrat Streameo v1 (envoi vers SYLAS) | Ajout seulement                                    | Streameo                  | Implémenté, à tester avec un compte réel |
| GitHub                           | API REST                               | Lecture                                            | GitHub                    | Implémenté, à tester avec un compte réel |
| Notion                           | API, intégration en lecture seule      | Import rejouable                                   | Voir ci-dessous           | Partiellement implémenté (import)        |
| Raccourcis Apple, Siri           | Jetons à portée                        | Ajout, assistant                                   | SYLAS                     | Implémenté, à tester avec un compte réel |

## Demandées par le Masterplan 2.0 (fiche à remplir au lot 20)

Google Calendar, Google Drive, Google Contacts, Google Maps, Microsoft Teams, OneDrive, Microsoft 365, Apple Reminders, Apple Notes, iCloud Drive, Slack, SportEasy, ING, Wise, Trade Republic, Accountable, Garmin Connect, Basic-Fit (au-delà du Raccourci), SNCB, Uber, WhatsApp, LinkedIn, Amazon, suivi des colis, ChatGPT / Dot, Gemini, Ollama. Statut de chacune : **Prévu**, sauf ChatGPT / Dot : **faisabilité à vérifier** par un essai réel au lot 17 ([ADR 0047](../decisions/0047-passerelle-des-agents.md)).

## Notion : qui fait foi

| Donnée                                           | Source de vérité | Pourquoi                                         |
| ------------------------------------------------ | ---------------- | ------------------------------------------------ |
| Tâches, objectifs, habitudes, bibliothèque       | SYLAS            | Importées une fois ; SYLAS les fait vivre        |
| Notes et ressources importées                    | SYLAS            | Liées aux autres éléments, cherchées par le sens |
| Documentation et pages qu'Alex garde dans Notion | Notion           | SYLAS peut les lire, sans les recopier           |

Pas de synchronisation dans les deux sens : elle crée des boucles et des conflits sans arbitre.
