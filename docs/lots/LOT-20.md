# Lot 20 — Connecteurs du Masterplan 2.0, par paquets

- **Branches** : `lot-20-fiches` (fiches et Google Agenda), `trains-sncb` (trains de la SNCB), `slack` (Slack), `linkedin-wise` (exports), `garmin` (Garmin), `trains-rdv` (trains vers un rendez-vous), `raccourcis-apple` (Rappels et Notes), `exports-netflix` (Netflix)
- **Livré le** : 17 décembre 2026, pour recette
- **Pourquoi** : le Masterplan 2.0 demande une fiche par intégration avant d'en coder une. Les fiches sont dans le [cahier des intégrations](../cahier-des-charges/integrations.md) ; Alex a choisi les quatre paquets (Google, Pratique, Exports, Sur demande), dans cet ordre.

## Première partie : fiches et Google Agenda

**Fiches.** Chaque intégration demandée a sa fiche : ce qu'elle apporte, l'accès réel (API, export, rien), le coût, les limites, sources datées. Quatre paquets sont proposés ; Maps et le suivi des colis restent soumis à l'accord d'Alex parce qu'ils coûtent.

**Google Agenda**, deux sens, un connecteur par compte Google :

| Fonction                                                                                            | Où                                                    |
| --------------------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| Connecteur `google-caldav` : même moteur que l'agenda iCloud, jeton OAuth au lieu d'un mot de passe | `src/connectors/google-caldav.ts`, `caldav/remote.ts` |
| Branchement : seule portée `calendar` (et l'adresse), compte essayé avant d'être gardé              | `src/connectors/google-accounts.ts`                   |
| Retour OAuth commun aux mails et à l'agenda, selon l'usage de la demande                            | `src/connectors/oauth-return.ts`                      |
| Réglages › Agenda : panneau « Google Agenda », reconnexion, message au retour                       | `src/components/settings/calendar-settings.tsx`       |
| Route de départ                                                                                     | `POST /api/calendar/connect/google`                   |

Ce qu'il faut faire une fois chez Google : [brancher-google-agenda.md](../runbooks/brancher-google-agenda.md) (activer l'API CalDAV, ajouter deux portées). Aucune migration.

## Règles

- **Une autorisation, un usage.** L'agenda ne reçoit jamais les portées de Gmail, même pour le même compte (`include_granted_scopes=false`), et un retour d'agenda n'est jamais pris pour une boîte mail.
- **Essayer avant de garder** : la liste des calendriers est lue avec le jeton neuf avant que rien ne soit enregistré.
- **Jeton refusé** : un seul nouvel essai avec un jeton renouvelé, puis « à réautoriser » (Réglages › Agenda › Reconnecter).

## Tests

- Unitaires : `tests/unit/google-agenda.test.ts` (en-têtes Basic et Bearer, portées, demandes d'avant le lot, adresses).
- Intégration : `tests/integration/google-agenda.integration.ts` (aller-retour complet contre les faux Google et CalDAV, reconnexion, case décochée, état à usage unique, jeton renouvelé, « à réautoriser »).
- Bout en bout : `tests/e2e/lot-02.spec.ts` (Réglages › Agenda ouvre Google avec la seule portée de l'agenda).

## Deuxième partie : trains de la SNCB (paquet Pratique)

Alex prend souvent le train. **Voyages** a un panneau **Trains (SNCB)** : ses trajets habituels (six au plus, deux gares chacun, un nom facultatif), les trois prochains trains de chacun et les perturbations qui en nomment une gare. **Aujourd'hui** montre les deux prochains trains des trois premiers trajets.

| Fonction                                                                                                      | Où                                                    |
| ------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| Client iRail : gares, trajets, perturbations ; User-Agent, réponses bornées et validées, cache en mémoire     | `src/connectors/irail.ts`                             |
| Trajets habituels (table `train_routes`, migration 0051), prochains trains, perturbations, panne d'iRail      | `src/domains/travel/trains.ts`                        |
| Actions `travel.train_route.add` (seule pour une IA) et `travel.train_route.remove` (sur validation)          | `src/actions/travel.ts`, routes `/api/voyages/trains` |
| Panneaux Voyages et Aujourd'hui, chargés pendant que la page s'affiche (Suspense) : iRail lent ne bloque rien | `src/components/travel/`                              |

Rien à faire chez un fournisseur : iRail est ouvert, sans compte. Seuls les identifiants des deux gares partent, depuis le serveur.

Tests : `tests/unit/trains.test.ts`, `tests/integration/trains.integration.ts` (faux iRail), `tests/e2e/lot-06.spec.ts` (ajouter, lire, retrouver dans Aujourd'hui, retirer).

### Trains vers un rendez-vous

**Voyages › Trains** garde aussi une **gare de départ habituelle** (table `train_settings`, migration 0055, action `travel.home_station.set`). Pour les deux prochains rendez-vous des 36 heures dont le lieu nomme une autre gare — la plus précise, en mots entiers (`stationForLocation`) —, **Aujourd'hui › Prochains trains** propose les deux derniers trains qui arrivent un quart d'heure avant (`trainsToAppointments`, iRail en « arrivée avant », heure de Bruxelles). Rien n'est gardé des horaires, et un rendez-vous sans gare reconnue ne coûte aucune requête.

### Rappels et Notes d'Apple

Apple n'ouvre ni l'un ni l'autre à un serveur : c'est l'iPhone qui envoie, par deux Raccourcis ([raccourci-rappels-et-notes.md](../runbooks/raccourci-rappels-et-notes.md)). « Rappels → SYLAS » vide une liste Rappels dans les tâches « à trier » (l'échéance passe en « 18/12/2027 09:30 », que la saisie rapide comprend) puis marque les rappels terminés ; « Partager vers SYLAS » range une note telle quelle. Seul changement de code : `/api/capture/note` accepte `nature: "note"`, qui range la note sans la rattacher à une réunion ni la faire résumer par Claude.

## Troisième partie : Slack (sur demande)

Ce qui attend Alex dans Slack arrive dans **Aujourd'hui › Qui attend quoi › On t'attend** : les conversations privées dont le dernier message n'est pas de lui (avec le nombre de messages depuis sa dernière réponse), et les mentions des 14 derniers jours auxquelles il n'a pas répondu. Pour chacune : **Slack** (ouvrir le message), **+ Tâche** (« Répondre à … », avec l'extrait et le lien), **Ignorer** (jusqu'au prochain message).

| Fonction                                                                                          | Où                                                                      |
| ------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| Client de l'API Web (jeton utilisateur, `ok: false` traduit, 429 attendu, lecture seule)          | `src/connectors/slack/api.ts`                                           |
| Connecteur `slack` toutes les 10 minutes ; branchement par jeton essayé                           | `src/connectors/slack.ts`, `slack-accounts.ts`                          |
| Ce qui attend (table `slack_waiting`, migration 0052), ignorer, tâche                             | `src/domains/mail/slack.ts`                                             |
| Actions `slack.waiting.dismiss` et `slack.waiting.to_task` (seules pour une IA, comme « traité ») | `src/actions/mail.ts`, route `/api/slack/attentes/:id`                  |
| Réglages › Mails › Slack ; Aujourd'hui › Qui attend quoi                                          | `src/components/settings/slack-settings.tsx`, `today/slack-waiting.tsx` |

Chez Slack, une fois : une application interne avec des portées de lecture ([brancher-slack.md](../runbooks/brancher-slack.md)).

## Quatrième partie : exports (LinkedIn, Wise, Trade Republic)

Décisions d'Alex (17 décembre) : de LinkedIn, **seulement le lien du profil** des personnes déjà dans ses contacts ; les relevés Wise et Trade Republic vont **dans Actual Budget**.

- **LinkedIn** : un champ « Profil LinkedIn » sur la fiche (lien propre, jamais envoyé à iCloud), et **Réglages › Contacts › LinkedIn** relit l'export « Relations » (Connections.csv) : par adresse mail, puis par nom quand une seule personne le porte. Un lien déjà saisi n'est jamais remplacé, aucune fiche n'est créée, rien d'autre du fichier n'est gardé. Colonne `crm_people.linkedin_url` (migration 0053) ; actions `crm.person.set_linkedin` (seule pour une IA) et `crm.linkedin.import` (sur validation) ; `src/domains/crm/linkedin.ts`.
- **Wise et Trade Republic** : pas de code. Ni l'un ni l'autre n'ouvre d'API à un particulier belge ; leurs exports (CAMT.053 ou CSV pour Wise, CSV pour Trade Republic) s'importent dans Actual, qui évite les doublons ([importer-wise-et-trade-republic.md](../runbooks/importer-wise-et-trade-republic.md)).

## Cinquième partie : Garmin (sur demande)

Décision d'Alex (17 décembre) : le gros par Apple Santé, l'API de Garmin seulement pour ce qu'Apple Santé ne reçoit pas, **sans double prise de données**.

- Séances, sommeil, pas et pouls au repos : Garmin Connect → Apple Santé → Health Auto Export (déjà branché). Rien de nouveau dans SYLAS, seulement le réglage dans l'app Garmin Connect.
- **Body Battery** et **VFC de la nuit** : connecteur `garmin` (`src/connectors/garmin.ts`), clé de l'API personnelle collée dans **Réglages › Sport › Garmin**, toutes les six heures, trois requêtes au plus (jeton de 24 h gardé, chiffré).
- **Pas de doublon** : `health_metrics` garde une valeur par jour et par mesure et note sa source (migration 0054) ; pour la Body Battery et la VFC, la valeur de Garmin passe devant celle d'Apple Santé (`PREFERRED_SOURCE`, `src/domains/health/metrics.ts`).
- **Santé › Mesures** : courbe « Body Battery (Garmin) » et colonne dans le tableau.
- L'API personnelle n'a pas de documentation publique hors du compte : chemins et formes de réponse viennent d'intégrations qui l'utilisent, la lecture est tolérante. **À confirmer sur le compte d'Alex.**

Pas à pas : [brancher-garmin.md](../runbooks/brancher-garmin.md).

## Sixième partie : exports RGPD (Netflix, Amazon, Uber et Bolt)

Alex a choisi Amazon, Uber / Bolt et Netflix (17 décembre). Chaque service doit lui donner une copie de ses données ; il la dépose dans **Réglages › Exports de tes services**, et SYLAS en tire ce qui complète son historique, sans garder le fichier.

- **Netflix** (`src/domains/streameo/netflix.ts`, action `streameo.netflix.import` sur validation, route `/api/imports/netflix`) : `ViewingActivity.csv` → historique de Streameo, profil « Netflix · … ». Séances additionnées par titre ; film vu dès 45 minutes, épisode dès 15 ; bandes-annonces ignorées ; un titre déjà importé ne l'est pas deux fois ; rien dans la reprise. Un seul événement `media.history_imported`, avec des comptes. Le Hall of Fame et le récap de l'année les comptent comme les films de Streameo.

- **Amazon** (`src/domains/inventory/amazon.ts`, actions `inventory.amazon.import`, `inventory.amazon.add` et `inventory.amazon.ignore` sur validation, routes `/api/imports/amazon…`, migration 0056) : `Retail.OrderHistory.1.csv` (ou l'ancien rapport de commandes) → **liste à trier**, jamais directement l'inventaire. « + Inventaire » crée un objet avec la date d'achat, le prix (en euros seulement) et la fin de la garantie légale (deux ans) ; « Ignorer » range l'article ; « Ignorer les … restants » range le reste après confirmation. Commandes annulées écartées, colis d'un même article additionnés, un article trié n'est jamais reproposé par un export plus récent. **Pas de double saisie** : les montants ne deviennent pas des dépenses (elles viennent de la banque, par Actual Budget), et l'achat se relie ensuite à la transaction depuis la fiche de l'objet, comme pour tout objet. Événements `inventory.amazon_imported` et `inventory.amazon_sorted`, avec des comptes.
- **Uber et Bolt** (`src/domains/travel/rides.ts`, action `travel.rides.import` sur validation, route `/api/imports/trajets`, migration 0057) : Alex n'en veut que les **villes sur la carte** (17/12). Uber `Rider/trips_data.csv` ; Bolt, le fichier des courses en CSV ou JSON (colonnes reconnues par leur nom, ville et pays tirés de l'adresse s'il le faut). Courses annulées et livraisons ignorées. Une ville déjà sur la carte (même pays, même nom ou à moins de 25 km : « Brussels » d'Uber rejoint « Bruxelles » des photos) reçoit seulement ses jours de visite ; sinon un lieu « trajets » (source `rides`, clé « rides|pays|ville ») est créé. Un lieu retiré ne revient pas. Ni montants (déjà dans Actual Budget), ni adresses, ni horaires gardés. Un nouveau pays donne son trophée comme les photos. Événement `travel.rides_imported`, avec des comptes.

## Reste à faire (parties suivantes)

- Paquet Google : Contacts **abandonnés** (17/12 : tous les contacts d'Alex sont sur l'iPhone ; deux sources feraient des doublons dans le CRM). Drive **en attente**, sans besoin exprimé.
- Sur demande : Maps et colis seulement avec l'accord d'Alex (payants).
