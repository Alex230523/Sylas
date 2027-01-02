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

## Demandées par le Masterplan 2.0 : fiches (lot 20, 17/12/2026)

Vérifié aux sources officielles le 17/12/2026 quand un lien est donné ; sinon, la ligne dit « hypothèse ». Aucun de ces services n'est branché : le statut le dit.

### Google (même application OAuth que les mails)

- **Google Calendar** — CalDAV de Google avec un jeton OAuth (portée `calendar`), connecteur `google-caldav`. Lecture et écriture des agendas Google (Workspace de Prêt, Gmail du club), par le même moteur que l'agenda iCloud : CalDAV plutôt que l'API Calendar, parce que la synchronisation dans les deux sens (ETag, conflits, boîte d'envoi) existe déjà et a ses tests. Gratuit. Source de vérité : Google, comme Apple Calendar l'est pour l'agenda d'Alex. **Implémenté, à tester avec un compte réel** ([runbook](../runbooks/brancher-google-agenda.md)). Limites : l'API CalDAV s'active dans Google Cloud ; tant que l'application Google reste « en test », l'accès se renouvelle chaque semaine.
- **Google Contacts** — People API, OAuth (`contacts`, portée sensible). Lecture et écriture, comme les contacts iCloud. Gratuit. **Prévu.**
- **Google Drive** — API Drive, OAuth. Avec `drive.file` (portée non sensible), SYLAS ne voit que les fichiers qu'il a créés ou qu'Alex lui ouvre ; tout le Drive demande une portée restreinte et une vérification de Google. Gratuit. **Prévu**, en `drive.file` : déposer un fichier du Drive dans Documents, ranger un export.
- **Google Maps** — Routes API (temps de trajet), Geocoding. Payant à l'usage, avec 10 000 appels gratuits par mois et par produit « Essentials » ([tarifs](https://developers.google.com/maps/billing-and-pricing/pricing-categories)) ; il faut un compte de facturation Google Cloud, donc l'accord d'Alex (budget). Un lien « Itinéraire » (adresse dans Google Maps ou Plans) existe déjà sans API. **Prévu**, seulement si Alex accepte un compte de facturation.

### Microsoft

- **OneDrive (compte personnel)** — Microsoft Graph, OAuth (`Files.ReadWrite`), même application que la boîte Outlook. Gratuit. **Prévu.**
- **Microsoft Teams, Microsoft 365** — Graph donne les conversations et réunions Teams d'un compte professionnel ou scolaire ; pour un compte personnel, les forums Microsoft signalent l'absence de droits ([exemple](https://learn.microsoft.com/en-sg/answers/questions/2183667/personal-microsoft-accounts-can-t-connect-teams-to)). Hypothèse : **non réalisable** avec le compte Outlook personnel ; à revoir si Alex a un compte Microsoft 365 professionnel.

### Apple sans API serveur

- **Rappels (Reminders)** — depuis iOS 13, les nouveaux Rappels ne passent plus par CalDAV ([BusyMac](https://www.busymac.com/docs/faqs/112990-reminders-in-ios-13-and-macos-catalina-drops-support-for-caldav)) ; il n'existe pas d'API serveur. Méthode possible : un Raccourci de l'iPhone qui envoie à SYLAS (jeton à portée, comme la capture). **Implémenté, à tester sur l'iPhone** : Raccourci « Rappels → SYLAS » qui vide une liste dans les tâches « à trier », échéance comprise, puis marque les rappels terminés ([runbook](../runbooks/raccourci-rappels-et-notes.md)).
- **Notes** — pas d'API. **Implémenté, à tester sur l'iPhone** : Raccourci « Partager vers SYLAS » de la feuille de partage ; la note est rangée telle quelle dans Notes (`nature: note`), sans réunion ni compte rendu de Claude ([runbook](../runbooks/raccourci-rappels-et-notes.md)).
- **iCloud Drive** — pas d'API web. Sur le Mac, le dossier iCloud Drive est un dossier local : SYLAS (profil Local) peut le lire s'il est monté. **Prévu**, profil Local seulement.

### Argent

- **ING (Belgique)** — banque, par PSD2 : Enable Banking dans Actual ([ADR 0026](../decisions/0026-finances-actual-budget.md)), déjà en place. **Implémenté, à tester avec un compte réel** (par Actual).
- **Wise** — un jeton personnel ne donne pas les relevés ni le financement des virements hors États-Unis, Canada, Australie, Nouvelle-Zélande, Singapour et Malaisie ([documentation Wise](https://docs.wise.com/guides/developer/auth-and-security/personal-api-token)) : pour un compte belge, pas de relevés par l'API. Méthode : PSD2 par Enable Banking si Wise y figure (hypothèse à vérifier), sinon import d'un relevé dans Actual. **Bloqué** (API) ; **import en place** : relevé CAMT.053 (ou CSV) de wise.com importé dans Actual ([runbook](../runbooks/importer-wise-et-trade-republic.md)).
- **Trade Republic** — pas d'API officielle pour un particulier ; seulement l'accès PSD2 des prestataires agréés ([guide TPP](https://assets.traderepublic.com/assets/files/TPP_API_Guide_v2.pdf)). Les bibliothèques « non officielles » imitent l'application et ne sont pas permises. **Non réalisable actuellement** (API) ; **import en place** : export CSV de l'app (avril 2026) importé dans Actual ([runbook](../runbooks/importer-wise-et-trade-republic.md)).
- **Accountable** — pas d'API publique ; « Accountable Connect » exporte vers le logiciel du comptable (Horus, Exact Online, Odoo, Octopus, Yuki), seulement à la demande du comptable ([aide Accountable](https://www.accountable.eu/en-be/help-center/accountable-connect-how-to-connect-accountable-to-your-external-accounting-software/)). **Non réalisable actuellement.**

### Sport et santé

- **Garmin Connect** — une « Personal API » permet à un utilisateur de lire ses propres données avec une clé qu'il crée lui-même (30 à 365 jours, jeton de 24 h), interdite aux applications commerciales à plusieurs utilisateurs ([FAQ Garmin](https://developer.garmin.com/gc-developer-program/personal/personal-faq/)). Coût non indiqué ; pas de documentation publique hors du compte, et un blocage signalé vers quelques dizaines de requêtes par jour ([forum Garmin](https://forums.garmin.com/developer/fit-sdk/f/discussion/448263/personal-api-request-for-batched-reads-graphql-or-a-multi-metric-daily-endpoint)). Alex a une montre Garmin (17/12) : **Implémenté, à tester avec un compte réel** — séances, sommeil, pas et pouls au repos par Apple Santé ; seulement la Body Battery et la VFC de la nuit par l'API, une valeur par jour et par mesure, Garmin prioritaire pour ces deux-là ([runbook](../runbooks/brancher-garmin.md)).
- **Basic-Fit (au-delà du Raccourci)** — pas d'API publique (hypothèse : aucune documentation trouvée). L'arrivée à la salle passe par le Raccourci et la séance par Apple Santé. **Non réalisable actuellement.**
- **SportEasy** — aucune API publique trouvée (hypothèse). **Non réalisable actuellement** ; à revoir si SportEasy ouvre un export (iCal du calendrier d'équipe : à vérifier, il s'abonnerait comme celui de Parasport Manager).

### Déplacements

- **SNCB** — iRail, API ouverte et gratuite (stations, départs, trajets, perturbations), sans clé ; 3 requêtes par seconde, User-Agent demandé ([documentation iRail](https://docs.irail.be/)). Lecture seule. **Implémenté, à tester avec un compte réel** pour les trajets habituels (iRail n'a pas de compte : il suffit de l'essayer sur le vrai service) : prochains trains et perturbations, dans Voyages et Aujourd'hui ([cahier Voyages](voyages.md)). Les trains vers un rendez-vous de l'agenda aussi (gare de départ habituelle, gare d'arrivée reconnue dans le lieu du rendez-vous).
- **Google (itinéraires)** — API Routes, avec une clé qu'Alex branche lui-même et un quota mensuel ; durée et distance entre deux lieux fréquents, à la demande ; appels « Essentials » seulement ([ADR 0086](../decisions/0086-itineraires-google-avec-quota.md)).
- **Uber et Bolt** — pas d'API pour l'historique d'un passager (hypothèse) ; export RGPD du compte en fichier. **Implémenté** (17/12) : Réglages › Exports, seules les villes des courses rejoignent la carte des Voyages (sans doublon avec les photos) ; ni montants, ni adresses gardés.

### Messagerie et réseaux

- **Slack** — une application interne à son propre espace garde les limites normales (plus de 50 requêtes par minute) ; les nouvelles limites de mai 2025 (1 requête par minute) visent les applications distribuées hors de la place de marché ([changelog Slack](https://docs.slack.dev/changelog/2025/05/29/rate-limit-changes-for-non-marketplace-apps)). Gratuit. **Implémenté, à tester avec un compte réel** : messages privés sans réponse et mentions oubliées dans « Qui attend quoi », tâche d'un clic ; lecture seule ([runbook](../runbooks/brancher-slack.md)).
- **WhatsApp** — pas d'API pour un compte personnel ; seule la plateforme WhatsApp Business existe (hypothèse, documentation Meta non relue ici). **Non réalisable actuellement.**
- **LinkedIn** — dans l'EEE et en Suisse, la « Member Data Portability API » permet à un membre de lire ses propres données (instantané complet, puis 28 jours de changements), par une application qu'il crée lui-même ([documentation LinkedIn](https://learn.microsoft.com/en-us/linkedin/dma/member-data-portability/member-data-portability-member)). Coût non indiqué. Alex ne veut que le lien du profil de ses contacts (17/12) : l'API n'est donc pas utile. **Implémenté, à tester avec un compte réel** : lien saisi sur la fiche, ou relu dans l'export « Relations » (Connections.csv) de LinkedIn, pour les seuls contacts existants ; rien d'autre n'est gardé.
- **Amazon** — pas d'API pour l'historique des commandes d'un client (hypothèse) ; les mails de commande sont déjà lus (colis). Export RGPD (« Demander vos données » › « Vos commandes ») : `Retail.OrderHistory.1.csv`. **Implémenté** (17/12) : Réglages › Exports, les articles commandés attendent un tri ; « + Inventaire » crée l'objet avec sa garantie légale. Les montants ne deviennent pas des dépenses (déjà dans Actual Budget).
- **Netflix** — pas d'API pour un abonné ; l'export RGPD (« Télécharger vos informations personnelles ») contient `ViewingActivity.csv`. Ajouté le 17/12 à la demande d'Alex (Amazon, Uber/Bolt et Netflix). **Implémenté** : Réglages › Exports, les titres vus rejoignent l'historique de Streameo.
- **Suivi des colis** — aujourd'hui, les colis viennent des mails. Les services d'agrégation (17TRACK et autres) facturent par colis suivi, sans gratuité publiée ([17TRACK](https://www.17track.net/en/blog/tracking-api-pricing-models-explained-per-call-vs-per-shipment-how-to-estimate-your-real-cost)). **Prévu** seulement avec l'accord d'Alex sur un coût.

### IA

- **ChatGPT / Dot** — essai réel au lot 17 ([runbook](../runbooks/essai-de-dot.md)) ; décision après l'essai.
- **Gemini** — API Google AI ; le palier gratuit sert à entraîner les modèles de Google et peut être relu par des personnes, et seuls les services payants sont permis pour un client offert à des utilisateurs de l'EEE, de Suisse ou du Royaume-Uni ([conditions Gemini API](https://ai.google.dev/gemini-api/terms)). Donc payant, et à classer « entraîne sur les données » s'il était gratuit. **Prévu**, comme troisième fournisseur du lot 18, seulement payant.
- **Ollama** — fait au lot 18 ([runbook](../runbooks/modele-local-ollama.md)). **Implémenté, à tester avec un compte réel.**

### Paquets proposés

1. **Google** : Calendar, Contacts, Drive (`drive.file`) — une seule application, déjà en place pour Gmail ; gratuit.
2. **Pratique** : SNCB par iRail (gratuit, sans compte), Rappels et Notes d'Apple par Raccourcis.
3. **Exports** : LinkedIn (API de portabilité), relevés Wise et Trade Republic en import, exports RGPD (Uber, Amazon) déposés dans SYLAS.
4. **Sur demande** : Garmin (si montre Garmin), Slack (si espace utilisé), OneDrive, Google Maps (compte de facturation), suivi des colis (payant).

## Notion : qui fait foi

| Donnée                                           | Source de vérité | Pourquoi                                         |
| ------------------------------------------------ | ---------------- | ------------------------------------------------ |
| Tâches, objectifs, habitudes, bibliothèque       | SYLAS            | Importées une fois ; SYLAS les fait vivre        |
| Notes et ressources importées                    | SYLAS            | Liées aux autres éléments, cherchées par le sens |
| Documentation et pages qu'Alex garde dans Notion | Notion           | SYLAS peut les lire, sans les recopier           |

Pas de synchronisation dans les deux sens : elle crée des boucles et des conflits sans arbitre.
