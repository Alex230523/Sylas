# 0028 — Sport : Apple Santé tient le journal des séances, Strava est seulement affiché

- **Date** : 2026-12-03
- **Statut** : Acceptée — amendée le 30/12/2026 par l'[ADR 0079](0079-conseil-sport-par-ia.md) : une catégorie « Sport et forme », éteinte par défaut, qu'Alex peut ouvrir à un fournisseur pour le seul conseil sport
- **Lot** : 05

## Contexte

Le module Sport du lot 5 doit tenir le journal de toutes les séances, faire avancer la rotation des séances de salle, suivre les objectifs, les records et le matériel, et proposer une séance plus légère après une mauvaise nuit. Le plan directeur cite trois sources : Apple Santé par l'app iOS **Health Auto Export**, **Strava** (affichage de ses propres données) et la **Basic-Fit** par un Raccourci iOS à l'arrivée. Alex a choisi au démarrage : « Apple Santé + Strava », et l'arrivée à la salle par Raccourci.

Ce qui a été vérifié le 3 décembre 2026 :

- **Apple Santé** n'a pas d'API côté serveur : seule une app de l'iPhone peut lire HealthKit. Health Auto Export envoie séances et mesures en JSON vers une adresse web (automatisation « REST API ») ; l'iPhone doit être déverrouillé pour qu'un envoi parte.
- **Strava** : l'accord de l'API limite le cache à **7 jours** (§ 6.2), interdit d'en tirer des données gardées ou dérivées (§ 5.4, 5.5), d'en nourrir une IA, fenêtre de contexte comprise (§ 5.3), et de les montrer à quelqu'un d'autre que l'athlète (§ 2.3). Depuis le 30 juin 2026, le niveau « Standard » de l'API demande un abonnement Strava au développeur (ici Alex). L'API change d'adresse : `https://api-v3.strava.com` à partir du 4 janvier 2027, l'ancienne `https://www.strava.com/api/v3` s'arrête le 1er juin 2027, comme la route `deauthorize` (remplacée par `/oauth/revoke`).
- **Basic-Fit** n'a pas d'API publique ; une PWA ne peut pas suivre la position en arrière-plan.

## Décision

- **Apple Santé est le journal durable.** Health Auto Export poste sur `POST /api/capture/sante` avec un jeton de capture de portée « Apple Santé » (`sante`, [ADR 0015](0015-jetons-de-capture.md) étendue) : ce jeton ne permet que d'ajouter, jamais de lire ; 60 envois par minute, 10 Mo par envoi. Chaque séance devient un élément `workout` (source `apple-health`) repéré par l'identifiant de Health Auto Export (ou une empreinte nom + début + fin) : un renvoi ne crée pas de doublon et ne met à jour que les mesures ; les corrections d'Alex restent ; une séance retirée ne revient pas.
- **Les mesures vont au module Santé, chiffrées** : sommeil, variabilité cardiaque (VFC), pouls au repos, poids, pas, pleine conscience, énergie active, regroupés par jour (`health_metrics`, une ligne par sorte et par jour, contexte `health:metric:<id>:value`, [ADR 0024](0024-sante-chiffree.md)). Elles ne se lisent que dans la zone santé (`/sante/mesures`, connexion de moins de 10 minutes, ouverture notée à l'audit) et par le worker. Les envois sont notés sans contenu (`apple_health_receipts`, 60 jours).
- **L'arrivée à la salle prépare la séance.** Une automatisation personnelle « Arrivée » de Raccourcis poste sur `POST /api/capture/sport` (jeton de portée `sport`, qui ne permet que cela) : SYLAS note une séance « à confirmer » avec la séance suivante de la rotation et répond une phrase à afficher (« Séance A — Poussée. Bonne séance ! »). Deux arrivées à moins de 3 heures sont la même visite. La séance de la montre la confirme seule (arrivée notée jusqu'à 4 heures avant son début ou 30 minutes après) ; sinon Alex la confirme ou l'écarte d'un clic. Une séance de musculation d'au moins 20 minutes reçue sans arrivée prend la séance suivante (une par jour).
- **La rotation avance sur les séances faites** : la suivante est celle qui suit la dernière faite, quel que soit le jour ; une séance sautée ne la fait pas avancer. Les jours d'entraînement ne servent qu'à dire « séance prévue » ou « repos ».
- **La forme du jour est calculée par le worker**, jamais par Claude : nuit de moins de 6 h (moins de 5 h : très courte), VFC sous 80 % de sa moyenne de 28 jours, pouls au repos 5 bpm au-dessus de la sienne (5 valeurs au moins pour une moyenne). Elle est gardée sous forme d'un **niveau et de raisons génériques** (`sport_readiness`) : les écrans du sport, le cockpit, le briefing et le Raccourci lisent cette ligne, jamais une mesure. Un jour d'entraînement, une notification sans aucun chiffre propose la version allégée, une fois. Ce n'est pas un avis médical, et cela se coupe (Sport › Plan).
- **Les progrès sont calculés** depuis les séances faites : objectifs de volume (séances, kilomètres, heures sur une période) et courses datées, records (distance, durée, allure, dénivelé) notés sur la séance, médailles par paliers, volume par semaine. Retirer une séance corrige tout.
- **Le matériel compte ses kilomètres sur les séances de SYLAS** : le vélo par défaut reçoit les sorties à vélo, les chaussures par défaut les courses. Un entretien qui atteint son intervalle crée une tâche ; la cocher remet le compteur à zéro. Le compteur de Strava, s'il est branché, s'affiche à côté sans être gardé.
- **Strava est seulement affiché.** Alex crée sa propre application Strava ; son identifiant et son secret sont chiffrés comme ceux des applications de mail. Autorisation OAuth sans PKCE (Strava ne le propose pas), portées `read,activity:read_all,profile:read_all` (lecture seule), jeton de rafraîchissement remplacé à chaque renouvellement. Toutes les 30 minutes, le connecteur `strava` copie les activités des 7 derniers jours (et le matériel une fois par jour) dans `strava_activities` et `strava_gear` ; une tâche du worker efface chaque heure ce qui a plus de 7 jours, même Strava coupé. Ces données ne deviennent **jamais** des éléments, n'entrent ni dans la recherche, ni dans le journal, ni dans le briefing, et ne partent **jamais** chez Claude. Débrancher retire l'accès chez Strava (`/oauth/revoke`) et efface tout le cache. L'adresse de l'API suit les dates annoncées par Strava (`stravaApiBases`).
- **Rien du sport ne part chez Claude** : ni séance, ni note, ni mesure. La ligne « Séance prévue aujourd'hui » du briefing est ajoutée par SYLAS après Claude, comme les prises du lot 3.

## Conséquences

- Sans Health Auto Export, ou l'iPhone verrouillé, rien n'arrive : la saisie d'une séance reste possible, et l'écran Sport dit qu'Apple Santé n'a encore rien envoyé.
- Le journal des séances vit dans SYLAS et dans Apple Santé : rien n'est perdu si Strava est débranché, ou si Alex ne prend pas l'abonnement Strava (le module marche sans).
- Des mesures de santé entrent dans SYLAS : elles suivent toutes les règles de la zone santé (chiffrées, jamais dans une notification, jamais chez Claude).
- Le changement d'adresse de l'API Strava en 2027 ne demande rien : les deux adresses sont essayées pendant la période de transition.

## Alternatives écartées

- **Strava comme journal des séances** : impossible de garder plus de 7 jours ou d'en tirer des statistiques durables (accord de l'API) ; une séance sans montre Strava n'existerait pas.
- **Une app iOS native qui lit HealthKit** : une app à publier et à maintenir, alors que SYLAS est une PWA ([ADR 0011](0011-pwa-et-notifications.md)) ; Health Auto Export le fait déjà.
- **L'export XML d'Apple Santé** importé à la main : rien d'automatique.
- **La position suivie par SYLAS** pour repérer la salle : une PWA n'a pas la localisation en arrière-plan ; Raccourcis le fait, sans rien envoyer d'autre que l'arrivée.
- **La forme du jour par Claude** : des mesures de santé chez Claude, interdit par l'[ADR 0024](0024-sante-chiffree.md) ; les règles sont simples et lisibles.
- **Les chiffres de la nuit sur l'écran du sport** : un écran qui reste ouvert ou une notification sur un écran verrouillé les montreraient ; le niveau et des mots suffisent pour décider d'alléger.

## Complément du 17 décembre 2026 : la section Trek

Alex veut voir toutes ses randonnées sur une carte, avec leurs traces, y compris celles d'avant SYLAS. L'API Strava ne le permet pas (cache de 7 jours) ; son **archive Strava** le permet : c'est l'export de ses propres données (RGPD), téléchargé depuis son compte, et non une lecture par l'API, dont l'accord ne s'y applique donc pas.

- `npm run import:strava -- --dossier <archive dézippée>` lit `activities.csv` et les traces (`activities/*.gpx`, `.tcx`, `.fit`, compressées ou non), **sur la machine de SYLAS, sans réseau**. Seules les randonnées sont gardées par défaut (`--sports` pour élargir). Chaque activité devient une séance `workout` de source `strava_archive`, repérée par son identifiant Strava (rejouable, jamais doublée) ; une randonnée déjà venue d'Apple Santé (même sport, début à 15 minutes près) reçoit la trace au lieu d'être doublée.
- Apple Santé envoie aussi la **route** et la **température** d'une séance quand l'automatisation de Health Auto Export les inclut.
- **La trace est chiffrée** (`workout_tracks.points_enc`, contexte `workout_tracks.points:<séance>`) : elle dit où Alex habite et où il dort. Elle est allégée (2 000 points au plus, la forme à 5 m près) et ne garde pas les heures. Elle n'est déchiffrée que pour la page Sport › Treks, et ne part **jamais** chez Claude.
- Un **trek de plusieurs jours** est un élément `trek` qui regroupe des séances (`trek_days`) ; ses nuits se comptent entre le premier et le dernier jour. Les compagnons sont des fiches de Contacts reliées par « Concerne ».
- La température vient de la montre ou de Strava : aucun service météo n'est appelé (il faudrait lui envoyer les lieux).

## Complément du 31 décembre 2026 : le rappel « course à garder »

Alex veut que SYLAS garde ses courses « par tous les moyens ». L'API ne le permet pas, mais SYLAS peut lui rappeler d'exporter le fichier d'une course avant qu'elle ne soit plus visible.

- L'automatisation « Courses Strava à garder » (tous les jours à 18 h) regarde le cache : une course qui n'y sera plus dans les 30 heures et qui n'a pas de séance dans SYLAS (début à 15 minutes près) déclenche **une** notification par jour.
- La notification ne porte **ni nom, ni distance, ni date, ni nombre de courses**. Le journal des automatisations dit seulement « rappel envoyé ».
- Elle dit tout de même qu'une course existait chez Strava : c'est une donnée tirée de l'API. Elle porte donc la source `strava` et **s'efface avec le cache**, au bout de 7 jours (`purgeStravaCache`, chaque heure).
- Strava débranché ou coupé : aucun rappel.
