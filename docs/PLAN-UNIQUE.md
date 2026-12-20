# Plan unique du 18 décembre 2026 — suivi

Le plan d'amélioration remis par Alex le 18/12/2026 (« SYLAS • Plan unique pour Claude Code », 45 étapes, 2 audits, 8 maquettes M1 à M8) regroupe ses demandes précédentes et ses dernières corrections. Le document lui-même reste hors du dépôt ; ce fichier en tient l'avancement. Les numéros du plan sont **indépendants des lots** du dépôt.

Règle : **une étape à la fois**, sur le numéro donné par Alex. Une étape n'est « faite » que si son comportement est vérifié par des tests (et une recette quand il le faut), jamais parce que du code existe. Aucun déploiement, aucune opération extérieure réelle, aucune donnée privée dans les journaux ou les captures.

## Règles prioritaires (valables pour chaque étape)

| Catégorie | Gestion principale               | Calendrier                       | Aujourd'hui et Projets                                                             |
| --------- | -------------------------------- | -------------------------------- | ---------------------------------------------------------------------------------- |
| Couple    | Contacts et cercle Couple        | Événements et participants liés  | Aucune carte projet                                                                |
| Famille   | Contacts et cercle Famille       | Idem, avec rendez-vous familiaux | Aucune carte projet                                                                |
| Amis      | Contacts et cercle Amis          | Inclut le calendrier Teuf        | Aucune carte projet                                                                |
| Foyer     | Maison / Home, courses, routines | Inclut Ménage et entretien       | Aucune carte projet                                                                |
| Vacances  | Vacances dans Voyages            | Séjours et événements planifiés  | Aucune carte projet ; créneau en lecture seule sur Aujourd'hui, lien vers Vacances |

Une catégorie organise des données ; elle ne devient pas un projet. Les maquettes priment sur les exemples ; leurs chiffres sont illustratifs.

## Avancement

État : **à faire**, **en cours**, **en revue** (pull request ouverte, tests verts), **fait** (fusionné), **déjà couvert** (vérifié, rien à changer).

| N°  | Étape                                                       | Dépend de  | État         | Pull request / preuve |
| --- | ----------------------------------------------------------- | ---------- | ------------ | --------------------- |
| 01  | Séparer catégories de calendrier et projets                 | —          | **fait**     | #125, voir ci-dessous |
| 02  | Menu latéral : retirer « DOMAINES » et les doublons         | 01         | **fait**     | #126, voir ci-dessous |
| 03  | Relier les cinq catégories à leurs modules et au calendrier | 01, 02     | **fait**     | #127, voir ci-dessous |
| 04  | Stabiliser la CI à minuit                                   | —          | **fait**     | #128, voir ci-dessous |
| 05  | Comparer le Mac à la version servie (lecture seule)         | —          | **fait**     | #129, voir ci-dessous |
| 06  | Vérifier OAuth et les règles mail                           | —          | **fait**     | #130, voir ci-dessous |
| 07  | Débloquer les clics et les fenêtres                         | —          | **fait**     | #131, voir ci-dessous |
| 08  | En-tête et briefing                                         | 01         | **en revue** | #132, voir ci-dessous |
| 09  | Capture et composition                                      | 02         | **en revue** | #133, voir ci-dessous |
| 10  | Fil chronologique                                           | 08         | **en revue** | #134, voir ci-dessous |
| 11  | Tâches, attentes et alertes                                 | 10         | **en revue** | #135, voir ci-dessous |
| 12  | Santé et sport (aperçu)                                     | —          | **en revue** | #136, voir ci-dessous |
| 13  | Agenda : lecture et création                                | —          | **en revue** | #137, voir ci-dessous |
| 14  | Agenda : gestes et déplacement                              | 13         | **en revue** | #138, voir ci-dessous |
| 15  | Agenda : chevauchements acceptés                            | 13         | **en revue** | #139, voir ci-dessous |
| 16  | Semaine et arbitrage                                        | 15         | **en revue** | #140, voir ci-dessous |
| 17  | Hall of Fame (bandeau)                                      | 07         | **en revue** | #141, voir ci-dessous |
| 18  | Socle des douze fenêtres                                    | 07, 10     | **en revue** | #142, voir ci-dessous |
| 19  | Réunions, anniversaires et voyages                          | 18, 03     | **en revue** | #143, voir ci-dessous |
| 20  | Séances, rendez-vous médicaux et prises                     | 18         | **en revue** | #144, voir ci-dessous |
| 21  | Colis, factures et dossiers projet                          | 18         | **en revue** | #145, voir ci-dessous |
| 22  | Tâches, validations et mails                                | 18         | **en revue** | #146, voir ci-dessous |
| 23  | Habitudes et mesures                                        | 03         | **fait**     | #147, voir ci-dessous |
| 24  | Concentration                                               | —          | **fait**     | #148, voir ci-dessous |
| 25  | Prévision financière commune                                | —          | **fait**     | #149, voir ci-dessous |
| 26  | Page Finances                                               | 25         | **fait**     | #150, voir ci-dessous |
| 27  | Finances sur Aujourd'hui                                    | 25, 26     | **fait**     | #152, voir ci-dessous |
| 28  | Projets : vue de pilotage                                   | 01         | **fait**     | #153, voir ci-dessous |
| 29  | Cartes Mes projets                                          | 01, 28     | **fait**     | #154, voir ci-dessous |
| 30  | Fenêtre projet commune                                      | 07, 29     | **fait**     | #155, voir ci-dessous |
| 31  | Tigerstorm : club et défraiements                           | 30         | **fait**     | #156, voir ci-dessous |
| 32  | Tigerstorm : finances du club                               | 30, 25     | **fait**     | #157, voir ci-dessous |
| 33  | PRÊT : activité et support                                  | 30         | **fait**     | voir ci-dessous       |
| 34  | PRÊT : revenus personnels                                   | 30         | **fait**     | voir ci-dessous       |
| 35  | Contacts : fusion avec accord                               | 03         | **fait**     | voir ci-dessous       |
| 36  | Santé : contacts d'urgence                                  | 35         | **fait**     | voir ci-dessous       |
| 37  | Mutuelle : lire et vérifier un contrat                      | —          | **fait**     | voir ci-dessous       |
| 38  | Assurance employeur et remboursements                       | 37         | **fait**     | voir ci-dessous       |
| 39  | Sport : aperçu et matériel                                  | 12         | **fait**     | voir ci-dessous       |
| 40  | Salle : bibliothèque et modèles                             | 39         | **fait**     | voir ci-dessous       |
| 41  | Salle : performances et muscles                             | 40         | **fait**     | voir ci-dessous       |
| 42  | Course et planification dans l'agenda                       | 13, 40     | **fait**     | voir ci-dessous       |
| 43  | Objectifs et Hall of Fame                                   | 41, 42     | **fait**     | voir ci-dessous       |
| 44  | Conseils facultatifs                                        | 41, 42, 43 | **fait**     | voir ci-dessous       |
| 45  | Recette finale des 18 vues                                  | toutes     | **fait**     | voir ci-dessous       |

Les dépendances sont celles que le plan écrit (« Après 13 », « Après 37 », « Consommer le calcul 25 »…) et celles du code : un composant partagé avant ses usages (la fenêtre du 18 avant les fiches 19 à 22), la règle des catégories (01) avant tout ce qui touche aux projets ou aux catégories.

## Étape 01 — Séparer catégories de calendrier et projets

**Constat sur 337b077 (vérifié).** `src/server/project-cards.ts` n'excluait que `perso`, `sante`, `sport` et `homestead` : Couple, Famille, Amis, Vacances (sous-casquettes de Perso) et Foyer avaient chacun leur carte sur Aujourd'hui et dans Projets (/hub), leur bulle rouge dès qu'une tâche du jour les portait, et une fenêtre /projets/<id>. Le test d'intégration ajouté échoue sur l'ancien fichier (« expected [ 'couple', 'famille', 'amis', … ] to not include 'couple' »).

**Ce qui change.**

- Une seule règle, dans le cœur : `src/lib/contexts/projects.ts` (`isProjectContext`, `projectContexts`). Elle tient aux identifiants stables (`couple`, `famille`, `amis`, `foyer`, `vacances`, plus `perso`, `sante`, `sport`, `homestead`), jamais aux libellés ; une sous-casquette d'une casquette personnelle est personnelle, une sous-casquette d'un projet reste un projet. Ni masquage CSS, ni migration, ni liste limitée aux projets d'exemple.
- Appliquée côté serveur partout où un projet se liste ou s'ouvre : cartes d'Aujourd'hui et de /hub (`buildProjectCards`, partagé par la page propriétaire et `loadProjectCards`), compteur de /hub, choix du projet d'une application branchée (Réglages › Applications des projets), fenêtre `/projets/[id]` (page et fenêtre interceptée).
- Ancien lien `/projets/<catégorie>` : redirection vers son espace — Vacances → /voyages, Foyer → /maison, Couple, Famille, Amis et Perso → /agenda, Santé → /sante, Sport → /sport, Homestead → /homestead.
- /hub sans aucun projet : le panneau le dit (« Aucun projet… ») au lieu de disparaître.
- Rien n'est retiré : `listContexts`, calendriers, filtres d'agenda, casquettes des mails et des notes, projets de tâches (/taches/projets) et leurs liaisons restent tels quels. Aucune donnée ne change (comptes d'événements, contacts, tâches, liaisons, casquettes et calendriers identiques avant et après).

**Tests.** Unitaires `tests/unit/project-contexts.test.ts` (règle, libellé renommé, sous-casquettes, cartes sans projet, redirections) ; intégration `tests/integration/projets-categories.integration.ts` (cinq catégories pleines, « Amis » renommée « Potes », calendrier « Teuf » rangé dans Amis, rendez-vous rangé dans Famille par le carnet, Tigerstorm, Prêt, Parasport Manager et un autre vrai projet, comptes avant/après, aucun projet) ; bout en bout `lot-14b.spec.ts` (Aujourd'hui et /hub sans carte de catégorie, compteur = cartes, catégories toujours dans l'agenda, anciens liens redirigés).

**Limites.**

- La redirection depuis la fenêtre interceptée (`@modal/(.)projets`) n'a pas de test bout en bout : plus aucun lien de l'interface n'y mène pour une catégorie ; elle partage le code de la page, testée.
- Le champ « Projet » des Notes range une note par casquette (une note peut être « Famille ») : laissé tel quel, ce n'est pas une carte projet. À renommer « Casquette » si Alex le souhaite.
- Le créneau Vacances en lecture seule sur Aujourd'hui et « Vacances dans Voyages » relèvent des étapes 03 et 19.
- Pas de capture avant/après : la vérification est faite par les tests sur données fictives.

## Étape 02 — Menu latéral : retirer « DOMAINES » et les doublons

**Constat (vérifié sur le code de l'étape 01).** `nav.tsx` affichait le titre isolé « Domaines » entre les entrées du quotidien et les sections ; `sitemap.ts` gardait une section « Organisation » (Tâches, Agenda, Mails, Contacts, Notes, Courses) qui doublait les entrées du quotidien, « Projets » en haut ET sous SYLAS, et « Déposer » comme entrée de premier niveau. Contacts n'était atteignable qu'en dépliant Organisation. Le nouveau parcours bout en bout échoue sur ce menu.

**Ce qui change.**

- Plus de titre « Domaines » : un fin trait décoratif (`.side-sep`, `aria-hidden`) et un espace régulier ; la règle `.side-label` est retirée de `globals.css` (plus aucun usage).
- Entrées du quotidien : Aujourd'hui, Agenda, Tâches, Mails, **Contacts (juste sous Mails)**, Notes, — depuis le 19/12, décision d'Alex : Mails, Messages, puis Contacts — **Projets (une seule fois, vers /hub ; marqué aussi sur une fenêtre /projets/…)**.
- Section « Organisation » supprimée après réaffectation : ses modules sont ceux du quotidien (`DAILY` dans `sitemap.ts`, jamais montré en section, mais qui garde leurs onglets : Tâches › Projets reste la vue métier `/taches/projets`, Mails › Newsletters, Contacts › Organisations, Notes › Graphe…). **Courses** passe dans la Maison.
- **Déposer** quitte le menu et devient un onglet de **Documents** (`/documents`, `/deposer`) : l'adresse et les imports sont inchangés, la recherche ⌘K le propose (« Déposer un texte ou un document »).
- **Vacances** est le premier onglet de Voyages (`/voyages`) ; la recherche dit « Vacances et voyages ».
- Santé et Sport restent deux modules distincts sous le résumé commun « Santé et forme ».
- **Compteur « À traiter »** : Mails affiche le nombre de mails à traiter (le même compte que l'onglet de Mails, `countMailViews`) ; la barre du téléphone le lit aux lecteurs d'écran. Si le compte échoue, la page s'affiche sans lui.
- Dans la recherche, l'entrée `/taches/projets` s'appelle « Projets de tâches » pour ne plus doubler « Projets ».
- Rien d'autre ne bouge : couleurs, recherche ⌘K, barre du téléphone (« Tout » ouvre le menu), sections dépliables, chevrons, état actif, Échap, mode concentration, hors ligne.

**Tests.** Unitaires `tests/unit/sitemap.test.ts` (cinq sections, pas d'Organisation, une seule entrée Projets vers /hub, Contacts sous Mails, Courses dans Maison, Déposer sous Documents, Vacances dans Voyages, Santé et Sport distincts, onglets du quotidien, compteurs) ; `boutons.spec.ts` parcourt aussi les pages du quotidien ; bout en bout `lot-14b.spec.ts` (aucun « Domaines », ni Organisation, ni Déposer dans le menu, Projets une fois, Contacts sous Mails, axe, clavier Entrée/Échap, anciennes adresses /deposer, /courses, /voyages, /taches/projets, /projets/tigerstorm, ⌘K « Déposer », 720 px (zoom 200 % d'un écran de 1440) et 390 px sans débordement). Ce parcours échoue sur le menu d'avant et passe sur le nouveau.

**Capture avant/après** (même zone, données fictives du bout en bout, 1440 px) : prise localement, non versionnée.

**Limites et sources manquantes.**

- La maquette M1 (« Screenshot 2026-12-18 at 00.21.43 ») n'est pas jointe : seul son nom figure dans le plan. Les « puces de couleur » de M1 n'ont donc pas pu être vérifiées ; le menu garde les couleurs existantes (casquettes dans les filtres, projets dans leurs cartes) sans en ajouter.
- Safari n'est pas testé (Chromium seulement dans ce conteneur) ; le zoom 200 % est approché par une fenêtre de 720 px.

## Étape 03 — Relier les cinq catégories à leurs modules et au calendrier

**Déjà en place (vérifié, gardé).** Migration 0049 (Teuf → Amis, Ménage → Foyer pour les calendriers existants, six habitudes), `special-days.ts` (fériés, fêtes, anniversaires calculés, jamais envoyés à Apple), règle par cercle `casquettes-perso`, coche d'habitude depuis le fil d'Aujourd'hui (par le titre) et depuis la Santé, une coche par habitude et par jour (clé unique) et coche automatique qui ne revient jamais sur un choix d'Alex. Aucun code ne crée de calendrier distant (recherche faite : ni MKCALENDAR, ni création de calendrier).

**Défauts trouvés et corrigés.**

- **La synchronisation défaisait les casquettes.** Chaque passage réécrivait la casquette (et les métadonnées) d'un rendez-vous déjà connu avec celle de son calendrier : un rendez-vous rangé dans Famille par le carnet revenait dans Perso. Prouvé : le test d'intégration « priorité » échoue sans la correction (« expected 'perso' to be 'famille' »). Un rendez-vous connu garde désormais sa casquette ; seul un nouveau prend celle du calendrier.
- **Changer la casquette d'un calendrier écrasait un choix manuel** : il touche désormais tous ses rendez-vous sauf ceux rangés à la main.
- **Un calendrier « Teuf » ou « Ménage » nouvellement synchronisé** n'avait pas de casquette (0049 ne valait que pour les existants) : même liste de noms à la découverte (`contextForCalendarName`), seulement si le connecteur n'impose rien d'autre que Perso ; un calendrier connu garde la sienne.
- **Une tâche du foyer replanifiée créait un second créneau** : elle déplace maintenant son créneau à venir (une tâche de projet peut toujours en avoir plusieurs).
- **Fêtes en double** : un jour calculé deux fois, ou déjà porté par un événement « journée entière » d'Apple (fériés abonnés, anniversaires), ne s'affiche qu'une fois.

**Ajouts.**

- Priorité d'une casquette : choix manuel (« Casquette et personnes » sur la fiche, action `calendar.event.set_context`, jamais envoyée à Apple), puis calendrier, puis cercle. En ambiguïté (deux cercles, ou une personne dans deux cercles), la fiche **suggère chaque cercle avec son motif** (« Lucie Exemple (famille) est invité·e ») et un bouton « Ranger dans … ».
- Couple, Famille, Amis : la fiche contact montre ses rendez-vous (invitée ou reliée) et crée un rendez-vous **relié à cette seule personne** (« Concerne »), rangé dans la casquette de son cercle, **sans invitation** (aucun ATTENDEE dans l'objet envoyé) ; la fiche d'un rendez-vous ouvre les personnes réellement liées. Un ancien lien /projets/couple, /famille, /amis mène désormais au cercle dans Contacts (au lieu de l'agenda, étape 01).
- Foyer : Maison montre « Le foyer » (rendez-vous Foyer des 14 jours, tâches du foyer, lien Courses).
- Vacances : sur Aujourd'hui, un rendez-vous de vacances se lit dans le fil et la semaine avec un lien « Ouvrir dans Vacances » (le séjour qui le couvre, sinon Voyages) ; rien d'autre ne s'y gère. La fiche d'un rendez-vous de vacances mène aussi au séjour.
- Habitudes : lien explicite rendez-vous → habitude (`calendar_events.habit_id`, action `calendar.event.link_habit`) ; la fiche coche l'occurrence du jour ; Aujourd'hui préfère le lien et garde le titre comme **suggestion** (« Habitude suggérée », bouton « Relier ») ; **jours prévus** par habitude (`habits.planned_weekdays`), à part de la fréquence (une habitude quotidienne le reste ; « jour prévu » affiché dans la Santé et sur Aujourd'hui).
- Migration 0058 (numérotée après 0056 et 0057 des PR #123 et #124).

**Tests.** Unitaires `categories-modules.test.ts` (noms de calendriers, suggestions avec motif et ordre stable, fêtes sans doublon, jours prévus) et `project-contexts.test.ts` (nouvelles redirections) ; intégration `categories-modules.integration.ts` contre un faux serveur CalDAV : Teuf → Amis et Ménage → Foyer pour des calendriers nouvellement synchronisés, choix manuel d'un calendrier gardé, priorité choix > calendrier > cercle avec deux synchronisations répétées, invité dans deux cercles (suggestions), calendrier en lecture seule (rien d'envoyé), série reliée à une habitude gardée à la synchronisation, une seule coche (Alex puis Apple Santé), jours prévus, rendez-vous créé depuis un contact sans invitation, tâche du foyer replanifiée (un créneau) contre tâche de projet (deux), changement de dates d'un séjour, aucune carte projet ; bout en bout `lot-14b.spec.ts` (casquette et habitude depuis la fiche, rendez-vous depuis un contact, « Ouvrir dans Vacances » dans le fil et la semaine, « Le foyer » dans Maison, jours prévus).

**Limites.**

- La casquette d'un calendrier se déduit de son nom seulement à sa découverte ; un calendrier déjà connu sans casquette n'est pas reclassé (c'est peut-être le choix d'Alex).
- Les invités d'un rendez-vous ne sont reconnus que par leurs adresses du carnet ; un invité sans adresse connue n'apparaît pas.
- L'habitude se coche depuis la fiche le jour même seulement (pas d'avance, pas de rattrapage d'ici : la page Habitudes garde 60 jours de rattrapage).
- Les jours prévus ne créent rien dans l'agenda : la planification des séances relève de l'étape 42.

## Étape 04 — Stabiliser la CI à minuit

**Constat (CI 298, job 154747995036, sur 337b077).** `journal-habitudes.integration.ts` attendait « Salle fictive » dans les lieux du jour ; `places` valait `[]`. La CI a tourné à 23 h 08 UTC le 17/12, soit 00 h 08 le 18 à Bruxelles : la fixture enregistrait l'arrivée « une heure plus tôt » (`Date.now() - 3_600_000`), donc à 23 h 08 le 17, hors de la journée du 18 que lisaient `gatherDay` et `listWorkouts` (bornes `startOfLocalDay`, heure de Bruxelles).

**Cause : la fixture, pas la règle.** Une journée se découpe à minuit à Bruxelles, changements d'heure compris ; une arrivée à 23 h 08 appartient bien à la veille. Aucune logique métier modifiée.

**Ce qui change.**

- La fixture enregistre l'arrivée à une heure fixe du jour testé, avec l'utilitaire de fuseau du dépôt : `zonedTimeToInstant(today, "09:00")`. Elle ne dépend plus de l'heure de la CI (la PR #122 l'avait déjà bornée au jour ; cette étape la rend fixe).
- Nouveau fichier `tests/integration/journal-jour-frontieres.integration.ts` :
  - reproduction de la CI : à 00 h 08 (23 h 08 UTC la veille), l'ancienne fixture tombe la veille et `places` est vide ; à midi, elle est dans la journée ; la nouvelle fixture l'est toujours ;
  - la veille exclue jusqu'à 23 h 59, minuit pile dans le jour ;
  - changements d'heure : journée de 23 heures le 29 mars 2026, de 25 heures le 25 octobre 2026, 23 h 30 dans le jour, minuit suivant dans le lendemain.
- Les assertions de confidentialité (texte et journée chiffrés, notification sans contenu) sont inchangées.

**Vérifié.** Les deux fichiers ; toutes les intégrations (582) ; `npm run check` (617) ; build ; E2E `lot-18` et `lot-19` avec leurs dépendances (125 passés).

**Observation, sans changement.** `recordArrival` dédoublonne contre toute arrivée des trois heures qui précèdent, sans borne vers l'avenir : une arrivée enregistrée « dans le passé » après une plus récente serait avalée. Cela n'arrive pas en vrai (le Raccourci envoie l'heure présente) ; les cas du nouveau fichier se suivent donc dans l'ordre du temps. À corriger seulement si une saisie à posteriori apparaît.

## Étape 05 — Comparer le Mac à la version servie (lecture seule)

**Existant.** `mettre-a-jour.sh` étiquette les images du commit court (`SYLAS_VERSION`) et imprime le retour arrière, mais n'enregistre rien. Le worker écrit sa version dans `worker_heartbeats` ; aucun écran ne la montrait. Le web avait la sienne en variable d'environnement, jamais affichée. `/api/health` ne dit que « ok ». Rien ne comparait les migrations du code servi à celles de la base, ni ce que garde chaque navigateur.

**Diagnostic de cette session.** Le Mac n'était pas relié à la session (pont hors ligne) : ni Docker, ni l'instance Tailscale, ni Safari n'ont pu être lus d'ici. Depuis GitHub : `main` = `eb1e91d` (#128), migrations 0001 à 0058 dans le code. La comparaison réelle reste à faire par Alex avec les deux outils ci-dessous.

**Ce qui change (lecture seule, métadonnées seulement).**

- `src/lib/system/version.ts` : `readDeploymentState` (version web, workers qui battent encore, noms des migrations appliquées, modules coupés, présence de budgets par `EXISTS`) et `compareDeployment`, pur, qui rend le tableau attendu / observé / verdict. « Inconnu » quand une moitié manque : on ne conclut jamais d'un silence. Une migration de la base inconnue du code signale un retour arrière.
- Réglages › Système : panneaux **Version servie** (le tableau) et **Ce navigateur** (mode d'affichage, service worker et « version plus récente qui attend », page hors ligne en cache, copie hors ligne chiffrée : présence et nombre, jamais le contenu ; rien n'est ouvert s'il n'existe pas, rien n'est désinscrit). Les noms des migrations voyagent avec le serveur autonome (`outputFileTracingIncludes`).
- `deploy/diagnostic-version.sh` : sur la machine, ajoute le `main` de GitHub (`git ls-remote`), les conteneurs réellement lancés et leur image, la réponse de l'instance Tailscale, le `sw.js` servi comparé au code, et distingue un serveur de développement sur le port 3000. Base lue en transaction `read_only`, seule la ligne `SYLAS_DOMAIN` de `deploy/.env` lue. En cas d'écart, il imprime la marche réversible.
- Runbook [verifier-la-version](runbooks/verifier-la-version.md) : la comparaison Safari normal / privé / application installée, sans rien effacer.

**Vérifié.** Tests unitaires (`system-version`, `diagnostic-version` : le script tourne contre de faux `docker` et `curl` et un dépôt jetable ; interdits vérifiés : aucun `up`, `build`, `pull`, `fetch`, `rm`, aucune écriture SQL, aucun secret affiché) ; intégration `version-servie` (lecture sans événement émis) ; E2E « plan 05 » à 1440 et 390 px sur le serveur autonome. `npm run check` (630), intégration (586), build, E2E complet (129). L'E2E a trouvé un vrai défaut, corrigé : à 390 px, le tableau défilant n'était pas joignable au clavier.

**Reste à faire (par Alex, sur le Mac).** Lancer `deploy/diagnostic-version.sh`, puis ouvrir Réglages › Système dans Safari, en navigation privée et dans l'application installée, et relever les écarts. Le « dernier déploiement réussi » n'est pas enregistré : il se lit par la date de construction de l'image web.

## Étape 06 — Vérifier OAuth et les règles mail

**Existant, vérifié (ae69f46 et 7a41b26).** `leave` quitte la page sans `router.refresh()` et revient « non occupé » par « Précédent » (`pageshow`) ; lien de secours au bout de 2,5 s ; `api()` explique réseau absent, page d'erreur d'un relais (code HTTP), HTML au lieu de JSON ; le secret enregistré est gardé si le champ est vide ; l'an 0008 et une date impossible sont refusés (`localDaySchema`, `assertSecretExpiry`) ; formulaires à secret en `method="post"`. Serveur : `state` à usage unique (empreinte en base, 10 minutes, consommé par `DELETE … RETURNING`), PKCE S256, adresse de retour fixe ; cookie de session `SameSite=Lax` (envoyé au retour du fournisseur, navigation de premier niveau) ; CSP `form-action 'self'`, sans effet sur `location.assign` ; le service worker ne touche pas aux navigations vers un autre site et passe le retour (`303`) tel quel. Règles mail : contacts du carnet en tête d'« À traiter » ; casquette d'expéditeur adresse > domaine > IA (`applyTriage`).

**Défauts prouvés, corrigés.**

- **Un retour refusé affichait un code.** Revenir de Google ou Strava avec une connexion de plus de 30 minutes donnait « Branchement interrompu : RECENT_AUTH_REQUIRED. », sur Réglages › Mails même pour un agenda. `returnFailure` (`src/connectors/oauth-return.ts`) traduit chaque refus en phrase qui dit quoi faire, la page propose « Reconfirmer mon identité » (`?reconfirmer=1`), et `pendingPurpose` (lecture seule) ramène sur la page de départ sans consommer la demande. La protection des 30 minutes ne change pas.
- **Une adresse d'autorisation absente donnait « Failed to construct 'URL': Invalid URL. »** (message du navigateur, en anglais) ; et `leave` acceptait toute adresse HTTPS, chez n'importe quel hôte. `checkAuthorizeUrl` (`src/lib/oauth-hosts.ts`) exige HTTPS chez le fournisseur choisi (Google, Microsoft, Strava), sans identifiants dans l'adresse ; sinon on reste sur place avec la raison.
- **« Reconfirme ton identité » sans moyen de le faire.** `Feedback` affiche le bouton de reconfirmation quand l'erreur est `RECENT_AUTH_REQUIRED` (Brancher, Réautoriser, applications OAuth, Strava, Google Agenda), sans quitter la page ni perdre la saisie.

**Tests.** Unitaires `oauth-hosts` (hôtes alignés sur `OAUTH_PROVIDERS`, refus, messages) ; intégration : `mail` (but d'une demande lu sans la consommer, demande refusée passé 10 minutes), `mail-senders` (nouveau mail trié par l'IA : adresse reliée > domaine relié > proposition de l'IA) ; E2E `lot-02` « plan 06 » : réseau coupé, 502, HTML au lieu de JSON, adresse absente, autre fournisseur, http, connexion de plus de 30 minutes, retour du fournisseur après 30 minutes (phrase, bouton, demande intacte) ; à chaque fois le bouton se débloque et les champs restent.

**Non exécuté ici.** La matrice réelle Safari et Chrome × Gmail et Microsoft jusqu'à une boîte visible après actualisation demande le Mac, un compte de test autorisé et le consentement de son titulaire : à faire par Alex (Réglages › Mails, « Brancher », puis actualiser). Les tests de bout en bout tournent dans Chromium ; WebKit n'est pas installé dans cet environnement, et WebKit n'est de toute façon pas Safari (ITP, autorisations, PWA). Le secret Google communiqué auparavant reste à renouveler par son titulaire.

## Étape 07 — Débloquer les clics et les fenêtres

**Reproduction, sans recharger** (`tests/e2e/plan-07.spec.ts`, dix cycles) : Aujourd'hui → carte Tigerstorm → Fermer → même carte → « précédent » → menu Projets (`/hub`) → carte Prêt → Échap → Aujourd'hui → trophée → Aujourd'hui. Puis : veille (page gelée puis réveillée), aller-retour chez Google simulé (« précédent » deux fois), perte de réseau, session expirée dans une autre fenêtre.

**Inspecté.** `today/projects.tsx` (le lien du titre couvre toute la carte par `::after` ; rien de positionné au-dessus), `route-dialog.tsx`, `@modal` (`(.)projets`, `[...catchAll]` qui ferme la fenêtre quand on suit un lien), `shell/nav.tsx`, focus, `inert`, fond, `pointer-events`, état « occupé » et service worker (les navigations vers un autre site ne passent pas par lui ; sans réseau, il sert la page hors ligne).

**Causes trouvées, corrigées.**

- **« Précédent » retirait la fenêtre sans la fermer.** Le `<dialog>` ouvert en modal quittait le DOM encore ouvert : Chromium le sortait de la couche supérieure mais laissait le focus sur la page entière (rien au clavier ne répondait plus là où on était) ; un navigateur qui garde l'arrière-plan inerte bloquerait tous les clics jusqu'au rechargement. `RouteDialog` ferme maintenant la fenêtre juste avant son retrait (effet de mise en page) sans revenir une seconde fois en arrière : le focus revient sur la carte. Le test échoue sur l'ancien code (« focus : inactive »).
- **Hall of Fame : la rangée d'Aujourd'hui écrasait la grille.** Les deux écrans partageaient `.trophies` ; la règle d'Aujourd'hui (`display: flex`) tassait les trophées de la page Hall of Fame en une rangée de cartes étroites. La rangée d'Aujourd'hui s'appelle `.trophy-row`.

**Distingué.** Cible réelle : la carte entière (souris, clavier, toucher loin du titre) et le trophée d'Aujourd'hui (`/hall-of-fame#trophee-…`, encadré à l'arrivée). Titre décoratif : un trophée de la page Hall of Fame n'est pas un lien et n'en a pas l'air. Erreur réseau : la page hors ligne (« Sans réseau », « Revenir à SYLAS ») au lieu d'une page d'erreur ; une action échouée dans la fenêtre dit « SYLAS ne répond pas : vérifie ta connexion (Tailscale), puis réessaie », garde la saisie et un nouvel essai n'écrit qu'une fois. Session expirée : la page de connexion, sans fenêtre fantôme. Lien direct `/projets/tigerstorm` : une page entière.

**Non exécuté ici.** Safari et l'application installée sur l'iPhone (WebKit absent de cet environnement) ; la vraie veille d'un Mac ou d'un iPhone (simulée par le gel de la page).

## Étape 08 — En-tête et briefing

**Référence.** M1 (capture d'écran du 18/12) n'est pas jointe ; la présentation suit le texte de l'étape et l'artboard « Version 2 — Aujourd'hui, complet » du canevas de maquettes (même ruban, mêmes blocs).

**Existant (337b077 et suivants).** Le ruban contenait déjà le compte à rebours, l'heure, l'itinéraire et le mode concentration (dedans) ; au-dessus des blocs, un titre « Aujourd'hui » et la date ; le briefing avait « Écouter » en titre de panneau et deux boutons (« Parler à SYLAS », « Briefings et revues ») ; la météo était un panneau blanc.

**Ce qui change.**

- Le ruban bleu regroupe la prochaine chose ; **Mode concentration** devient un bouton blanc à côté (`.today-top`, collé en haut). Le titre visible disparaît ; le `h1` reste pour les lecteurs d'écran (« Aujourd'hui, vendredi 18 décembre »).
- **Trajet** (`NextTrip`, sous Suspense) : quand un train d'iRail arrive à temps pour le rendez-vous, « Pars à 16 h 12 · train IC 1534 · 25 min », et la météo à l'heure du départ (« au départ : 8 °C, pluie, risque 70 % ») ; sans train, la météo à l'heure du rendez-vous ; sans rien, aucune ligne. Aucune durée à pied ou en voiture devinée. La météo lit maintenant la prévision horaire d'Open-Meteo (même appel, mêmes coordonnées arrondies).
- **Briefing** sur deux tiers : titre « Briefing du <jour> · écrit à <heure> », orbe, phrase d'accueil avec les chiffres du jour, **trois points saillants** (`briefingHighlights` : les puces du briefing, sinon ses phrases sans l'accueil), texte entier à déplier, **Parler à SYLAS** et **Écouter · N min** réunis ; les archives restent à un clic (« Archives » en titre). **Météo** bleutée sur un tiers.
- **Minuit** : passé minuit à Bruxelles, la page se relit une fois (`router.refresh`, données seulement), pour que le ruban et le briefing suivent le jour.
- **Débordement sur téléphone, trouvé en route** : un texte pour lecteur d'écran (« Ouvrir dans Vacances : … », étape 03) dans la semaine, cadre qui défile sans être bloc conteneur, élargissait Aujourd'hui de 266 px à 390 px. `.table-wrap` est maintenant `position: relative`. Et le lien « Ouvrir l'agenda » au milieu du texte de la semaine est souligné (axe : `link-in-text-block`).

**États.** Sans météo : pas de ligne de météo, panneau sans météo. Sans adresse : pas d'itinéraire ni de trajet. Sans voix (navigateur sans synthèse vocale) : pas de bouton « Écouter ». Sans briefing : la phrase d'accueil et ses chiffres, et « Le briefing du jour s'écrit à 6 h 30… Le lancer maintenant ». Sans rien d'agendé : « Plus rien d'agendé aujourd'hui », le bouton de concentration reste. Panne d'iRail : la ligne garde la météo.

**Tests.** Unitaires `today-header` (heure dite, départ retard compris, météo d'une heure, prévision horaire lue ou absente, `NextTrip` avec et sans train, panne d'iRail, points saillants, durée d'écoute, minuit à Bruxelles et jour de 25 heures) ; E2E `lot-14b` « plan 08 » à 1440 et 390 px (ruban et bouton côte à côte, bouton blanc, moments à gauche et filtres à droite, briefing ≈ deux fois la météo, météo teintée, pas de débordement, axe, minuit sans rechargement) ; `lot-02` (points saillants, texte entier, « Écouter · N min », Archives).

**Non vérifié ici.** Le rendu exact de M1 (image absente) ; Safari ; la ligne de trajet avec de vrais horaires d'iRail (simulés dans les tests unitaires).

## Étape 09 — Capture et composition

**Existant (337b077 et suivants).** Grille 3/2 : à gauche le fil, le sport, puis « À valider » et « Qui attend quoi » empilés à côté de « Mails » ; à droite À savoir, la remarque verte, les prises, les habitudes, les trains et les notifications ; Tâches en pleine largeur sous la grille. La capture gérait tâche et note.

**Ce qui change.**

- **Composition** : capture en pleine largeur ; à gauche le fil, Santé et sport, puis **À valider et Mails côte à côte**, **Notifications** dessous ; à droite **À savoir, la remarque verte, les habitudes, les Tâches, puis Qui attend quoi** ; Semaine, Finances, Projets et Hall of Fame en pleine largeur. **Prochains trains** et **Prises du jour** deviennent des panneaux repliables (`FoldPanel`) : les trains fermés par défaut, les prises ouvertes tant qu'une prise attend ; le titre reste lisible et le compteur visible.
- **Rendez-vous dans la capture** (`AppointmentCapture`, `appointmentDraft`) : la phrase (« Dentiste jeudi 14h30 ~45min #perso ») remplit un aperçu modifiable — titre, jour, heure, durée, casquette, journée entière — avant l'enregistrement (`calendar.event.create`). Ce qui est ambigu est dit : jour non précisé, jour vague (« la semaine prochaine »), date en chiffres (« 3/4 » lu comme le 3 avril), jour passé, heure absente (le bouton reste grisé et dit pourquoi), « #mot » inconnu. Une casquette choisie prime désormais sur celle du calendrier (déjà vrai depuis une fiche contact).
- **Tâche** : l'aperçu dit aussi qu'un « #mot » inconnu n'est pas une casquette et reste dans le titre.
- **Double validation** : `submitHandler` n'envoie un formulaire qu'une fois à la fois (double clic, Entrée puis clic) — partout dans SYLAS.
- La position dans la page ne bouge pas après une capture.

**Préservé.** Collage et notes sur plusieurs lignes (la première ligne est le titre), « #projet » dans une note, classement avant import dans Documents (non touché), hors ligne (non touché).

**Tests.** Unitaires `appointment-draft` (compris sans doute, valeurs par défaut, jour vague, date en chiffres, jour passé, #mot inconnu) ; E2E `lot-14b` « plan 09 » : positions à 1440 px, note sur trois lignes, « appeler le garage demain 9 h #auto » (aperçu, double clic = une tâche, position gardée), rendez-vous ambigu « 3/4 » sans heure corrigé puis double clic = un rendez-vous de 45 min dans Tigerstorm, 390 px sans débordement, axe ; `lot-03` et `lot-06` ouvrent les panneaux repliés.

**Non vérifié ici.** M1 (image absente) ; Safari ; le retour arrière du navigateur après une capture (comportement par défaut de Next, non retesté).

## Étape 10 — Fil chronologique

**Existant.** Le fil listait rendez-vous, tâches à heure fixe et prises : heure, point de couleur, titre et une ligne de détail ; toute la ligne était un bouton qui ouvrait la fiche. Pas de badge, pas d'action directe, pas de ligne « Maintenant », et rien ne distinguait le passé du réalisé. Colis, séance du jour et mails à échéance n'y figuraient pas.

**Ce qui change** (maquette « Version 2 — Aujourd'hui, complet »).

- **Ligne** : heure alignée, point de la casquette (plein pour un rendez-vous, cerclé pour une tâche), titre, seconde ligne, puis **badge** (Visio, Prise, Colis, Séance, Échéance, Annulé, « En même temps ») et **action** à droite. L'action est un lien ou un bouton **à côté** du bouton de la ligne, jamais dedans : « Fait » coche la tâche sans ouvrir la fiche ; la ligne ouvre toujours la fiche (`Dialog`).
- **Actions** : Rejoindre (visio, nouvel onglet ; seule une adresse https entière est reconnue), Fait (tâche), Commencer (tâche ou séance à venir), C'est pris (prises), Suivre (colis), Répondre (mail à échéance).
- **États** : ligne **Maintenant** (trait bleu de 2 px, heure dite aux lecteurs d'écran), **imminent** (commence dans l'heure ; à défaut, en cours) sur fond lavande, **passé non fait** atténué, **fait ou annulé** barré (et dit « (fait) »). La ligne Maintenant avance seule toutes les 30 s ; le changement de jour relit la page (étape 08).
- **Simultanéité** : deux rendez-vous qui se chevauchent portent « En même temps » (un rendez-vous annulé ne compte pas).
- **Rassemblé** : colis attendus aujourd'hui, séance prévue ou faite, mails « à traiter » dont l'échéance tombe aujourd'hui (`mailsDueOn`) — **sauf un mail déjà devenu tâche** (lien `created_from` vers une tâche non archivée), pour ne pas l'afficher deux fois. Les éléments sans heure s'affichent « Journée », en tête.
- Logique pure dans `src/lib/today-feed.ts` (`feedState`, `simultaneous`, `meetingUrl`, `sortFeed`).

**Préservé.** Filtre par casquette (`data-hat`), fenêtre de détail au clavier, prises de médicaments notées comme avant.

**Tests.** Unitaires `today-feed` (8 : Maintenant, imminent, passé/fait, simultanéité, annulation, adresse de visio, tri) ; intégration `mail-senders` « mails à échéance » (un mail devenu tâche n'est pas repris) ; E2E `lot-14b` « plan 10 » : trait bleu, visio imminente avec Visio et Rejoindre, annulé barré, « En même temps », tâche passée atténuée, **Fait coche sans ouvrir la fiche** (vérifié en base), clic sur la ligne = fiche, axe, ligne longue à 390 px sans débordement.

**Non vérifié ici.** M1 (image absente) ; Safari ; la fiche de détail reste générique (les fiches propres à chaque type viennent aux étapes suivantes).

## Étape 11 — Tâches, attentes et alertes

**Existant.** « Qui attend quoi » avait ses deux sens (mails qui demandent une réponse et Slack ; tâches en attente) ; Tâches rangeait en retard, aujourd'hui et bientôt ; les panneaux avaient leurs états vides. Mais « Relancer » ne faisait qu'ouvrir la tâche, « Répondre » ouvrait le mail sans aller à la réponse, « À savoir » renvoyait vers des listes (« 2 prêts en retard », « Documents à renouveler », tous les colis), aucun seuil n'était signalé, « À valider » n'avait pas de compteur, et seule l'arrivée à la salle pouvait être écartée dans « SYLAS a remarqué ».

**Ce qui change.**

- **Tâches** : trois groupes l'un sous l'autre — En retard, Aujourd'hui, **En attente d'une réponse** — avec leur nombre ; **À venir** (trois jours) replié, à un clic. Une tâche en attente n'apparaît plus aussi dans « Aujourd'hui ». Un groupe tronqué le dit (« 6 autres → », vers la vue des tâches).
- **Rangées compactes** dans « Qui attend quoi » : puce typée (Mail, Slack, Tâche), titre lié à sa source, source dessous, âge (orange puis rouge), action au bout. Compteur dans le titre.
- **Préparer sans envoyer** : « Répondre » ouvre le mail à sa réponse (`#reponse`, où le brouillon se prépare) ; « Relancer » ouvre un message préparé, modifiable, à copier — rien ne part de SYLAS.
- **À savoir lié à ses sources** : anniversaire → fiche du contact ; colis → son suivi chez le transporteur (adresse https seulement) ou sa fiche ; document → sa fiche (les deux plus proches, puis « N autres ») ; prêt → l'objet, avec une relance préparée ; **Seuil** (nouveau) → budget dépassé ce mois (Finances › Dépassements) et plafond de défraiement à 80 % puis 95 % (fenêtre Tigerstorm).
- **Compteurs** : « À valider » affiche le nombre de propositions en attente ; « Mails à traiter » garde le sien.
- **SYLAS a remarqué** : chaque remarque s'accepte (lien vers où agir) ou s'écarte pour la journée — « Pas aujourd'hui » pour la séance allégée, « Plus tard » pour les transactions à classer. La décision vit en base (migration 0059, action `cockpit.remark.dismiss`, événement `assistant.remark_dismissed` sans texte), donc vaut sur le Mac et l'iPhone ; le lendemain la remarque peut revenir. Interdit aux proches et aux IA.
- Pas de cadre bleu figé : après un clic à la souris dans ces panneaux, aucun contour ne reste (il n'apparaît qu'au clavier, `:focus-visible`) — vérifié par le test. Sans M1, le cadre exact visé n'a pas pu être identifié.

**Préservé.** Filtre par casquette (`data-hat`), Slack (Slack, + Tâche, Ignorer), états vides, hors ligne (non touché), « Mails à traiter » et son tri.

**Tests.** Unitaires `today-panels` (âge, couleur, textes de relance) ; intégration `remarques` (la bonne remarque, une fois, un seul événement sans texte ; refus d'une remarque inconnue, d'un proche, d'une IA) ; E2E `socle` (zéro donnée : Tâches et Qui attend quoi le disent) ; `lot-14b` « plan 11 » : groupes et À venir replié, libellé très long dans la carte, puces et actions, relance préparée sans aucune requête d'écriture, compteurs, seuil lié à la fenêtre Tigerstorm, la bonne remarque disparaît après « Plus tard », autre origine et requête sans session refusées, axe, 390 px ; `lot-03`, `lot-08` et `lot-14b` suivent les nouveaux liens.

**Non vérifié ici.** M1 (image absente) ; Safari ; « Signer » de la maquette (aucune source de documents à signer) ; le seuil de trésorerie d'un compte (« Trésorerie sous 6 500 € ») n'existe pas encore dans SYLAS — les seuils montrés sont ceux qui existent (budget, plafond).

## Étape 12 — Santé et sport

**Existant (vérifié).** Le bloc « Santé et sport » proposait Séances, Course et Forme, par semaine, mois ou année. Aucun chiffre de santé n'y apparaissait : « Forme » donnait un niveau sans valeur et renvoyait vers Santé › Mesures (zone protégée). La VO2 max n'était pas reçue d'Apple Santé.

**Ce qui change.**

- **Santé générale**, première vue du bloc (comme la maquette), à côté de Séances, Course et Forme : six tuiles en 3 × 2 — **VO2 max, sommeil (moyenne), fréquence au repos, variabilité cardiaque, pas par jour, poids** — avec valeur, unité, petite courbe et évolution par rapport à la période d'avant, sur **semaine (8), mois (12) ou année (5)**. Poids et VO2 max : la dernière valeur de la période ; les autres : la moyenne.
- **Contrôle serveur** : les mesures ne sont lues, déchiffrées et envoyées qu'avec une reconfirmation de moins de 30 minutes (`isRecentAuth`, la même règle que Santé › Mesures), et chaque ouverture va au journal d'audit (`health.record_viewed`, page « aujourdhui », sans contenu). Sinon le navigateur ne reçoit **que le nombre de mesures suivies** : résumé protégé et **Déverrouiller** (passkey, sans quitter la page).
- **Expiration pendant la lecture** : la grille connaît l'heure de fermeture ; à l'heure dite elle se cache et la page se relit, et le serveur ne renvoie plus de valeur.
- **Série incomplète** : une période sans mesure coupe la courbe ; la valeur montrée est la dernière mesurée, avec « Dernière mesure : … » ; pas de comparaison sans période d'avant.
- **États** : vide (« Aucune mesure sur cette période », lien pour brancher Apple Santé), verrouillé, erreur de lecture (« Réessayer », sans détail), reprise (Déverrouiller à nouveau).
- **VO2 max** reçue d'Apple Santé (`vo2_max`, la dernière du jour, 10 à 95 ml/kg/min), chiffrée comme les autres ; migration **0060** (sorte de mesure autorisée). Runbook Apple Santé mis à jour : cocher VO2 Max dans l'export.
- Le bloc reste affiché si le module Sport est coupé mais pas la Santé (Santé générale seule).
- Au passage : les liens courts d'« À savoir » (« Voir ») ont une cible d'au moins 36 px (axe la trouvait sous 24 px depuis l'étape 11).
- Au passage aussi : `trains.integration.ts` échouait le soir (un rendez-vous dans cinq heures finit le lendemain, le test ne donnait pas le jour de fin) ; il le donne maintenant.

**Préservé.** Séances, Course et Forme et leurs tableaux pour lecteur d'écran ; Santé › Mesures ; la reconfirmation de 30 minutes ; hors ligne (le service worker ne met aucune page en cache, l'instantané hors ligne n'a aucune mesure) ; les pages restent `Cache-Control: no-store`.

**Tests.** Unitaires `health-tiles` (moyenne et comparaison, dernière valeur, série incomplète, aucune mesure, date future ignorée) et `sport` (VO2 max reçue, la dernière du jour) ; E2E `lot-14b` « plan 12 » : verrouillé → résumé, Déverrouiller, aucune tuile, **aucune valeur dans le HTML** et `no-store` ; ouvert → six tuiles, VO2 max « dernière mesure », poids, période Année, audit écrit ; 390 px ; **expiration pendant la consultation** → les tuiles disparaissent seules et Déverrouiller revient ; axe.

**Non vérifié ici.** M1 (image absente) ; Safari ; le déverrouillage par passkey lui-même (le test rajeunit la session, comme les autres tests de la zone santé) ; l'état d'erreur (non provoqué en test). Sources manquantes : VO2 max tant que l'export d'Apple Santé ne la coche pas ; « objectif de pas tenu 5 jours sur 7 » de la maquette (aucun objectif de pas dans SYLAS).

## Étape 13 — Agenda : lecture et création

**Existant (vérifié).** Un clic sur un rendez-vous quittait la semaine pour la fiche `/agenda/evenements/[id]` (le défilement et la semaine choisie se perdaient au retour) ; « Nouvel événement » était un panneau dépliant en bas de page. Les blocs de moins de 15 minutes prenaient la hauteur d'un quart d'heure, avec l'heure et le titre sur deux lignes tronquées ; le détail ne passait que par une infobulle `title`.

**Ce qui change.**

- **Fenêtre sur place** (`EventWindow`) : un clic sur un rendez-vous l'ouvre à côté du bloc — à droite s'il y a la place, sinon à gauche, toujours entière à l'écran ; **sur téléphone, un panneau en bas**. `<dialog>` natif : focus gardé, Échap ferme, le focus revient au bloc. La page derrière ne bouge pas (même semaine, même défilement). Un clic avec Cmd, Ctrl ou la molette ouvre toujours la fiche.
- **Formulaires réutilisés** : la fenêtre charge l'événement (`GET /api/calendar/events/[id]`, lecture seule) et montre le **formulaire de modification de la fiche** (`EventEditor`), ou « Calendrier en lecture seule » ; une date d'une série propose sa propre suppression. Supprimer ferme la fenêtre au lieu de revenir à `/agenda`. « Ouvrir la fiche complète » reste à un lien.
- **« + Nouvel événement »** dans l'en-tête de l'agenda : la même fenêtre avec le formulaire de création ; tant que le titre est vide, elle s'appelle **« Nouvel événement »** ; **rien n'est écrit avant « Enregistrer »** (fermer sans enregistrer n'écrit rien). Le bouton s'appelle désormais « Enregistrer ».
- **Blocs courts** : moins de 30 minutes, le titre sur une ligne avec l'heure compacte si elle tient (« 10:30 ») ; 10 minutes ou moins, le titre seul ; **au focus**, le bloc s'agrandit avec l'heure, le lieu et le calendrier ; **au toucher**, la fenêtre donne tout le détail.

**Préservé.** Glisser une tâche du carnet sur la grille et la remettre au carnet ; couloirs des chevauchements ; liste par jour sur téléphone ; actions et droits (`calendar.event.update`, `calendar.event.delete`, `calendar.occurrence.delete`) ; la fiche complète.

**Tests.** Unitaires `calendar-layout` (placement : droite, gauche au bord, bas de l'écran, ni l'un ni l'autre, téléphone ; tailles 5, 10, 15, 29, 30, 45 min ; heure compacte) ; E2E `lot-14b` « plan 13 » : blocs de 5, 10 et 15 min sur une ligne, chevauchement côte à côte, focus clavier qui montre le détail, Entrée ouvre, Échap ferme et rend le focus, défilement et adresse inchangés, dimanche 23 h 30 → fenêtre à gauche et entière, lecture seule sans formulaire, brouillon sans écriture puis enregistrement, panneau bas à 390 px, axe ; `socle` passe par la fenêtre.

**Non vérifié ici.** Safari et le toucher réel sur iPhone (le téléphone est simulé en largeur) ; un lecteur d'écran réel.

## Étape 14 — Agenda : gestes et déplacement

**Existant (vérifié).** La grille acceptait une tâche glissée du carnet (glisser natif, avec « Choisir » au clavier) et un créneau né d'une tâche se glissait vers le carnet. Aucun geste ne créait un rendez-vous ni n'en déplaçait un : il fallait passer par le formulaire.

**Ce qui change.**

- **Tracer un créneau** sur la grille vide : à la souris (après 4 px de mouvement), ou au doigt par un **appui long** (400 ms) puis glisser — bouger avant l'appui long fait défiler la page comme avant. L'aperçu « Nouvel événement » et ses heures suivent le pointeur au quart d'heure ; au lâcher, **la même fenêtre de création** s'ouvre **préremplie** (jour, début, fin ; minuit devient le lendemain 00:00). Rien n'est écrit avant « Enregistrer ».
- **Déplacer un rendez-vous** : glisser son bloc montre un **aperçu** à la place d'arrivée, **deux lignes discrètes** et **les deux heures** ; le bloc d'origine pâlit. Même durée, au quart d'heure, dans la grille (6 h → minuit), vers un autre jour en changeant de colonne. Au lâcher, une seule écriture (`calendar.event.update`, qui part vers Apple Calendar par la file d'envoi CalDAV, comme toute modification) ; l'aperçu reste jusqu'à la relecture de la semaine.
- **Annulation** : Échap pendant le geste, ou une interruption du navigateur ; un lâcher à la même place n'écrit rien ; le clic qui suit un déplacement n'ouvre pas la fenêtre.
- **Échec visible** : si le serveur refuse (calendrier fermé entre-temps, conflit), le message s'affiche et le bloc revient à sa place.
- **Doublons** : un second déplacement attend la fin du premier ; la création passe par le formulaire, protégé contre le double clic depuis l'étape 09.
- **Récurrence** : **une date d'une série ne se déplace pas** à la souris, et SYLAS ne change jamais toute la série sans choix explicite (« Ouvre la fiche » ; ses horaires se changent dans Apple Calendar, comme avant). Ne bougent pas non plus : calendrier en lecture seule, rendez-vous annulé, rendez-vous sur plusieurs jours (une phrase dit pourquoi).
- **Alternative clavier** : « + Nouvel événement » (jour et heures au clavier) et, pour déplacer, la fenêtre du rendez-vous (Entrée sur le bloc, puis ses heures).

- Au passage : le test des trains de `lot-06` échouait le soir (rendez-vous qui passe minuit sans jour de fin), comme celui d'intégration à l'étape 12 ; il donne maintenant le jour de fin.

**Préservé.** Glisser une tâche du carnet sur la grille ou dans une période de flow, et un créneau né d'une tâche vers le carnet (glisser natif, inchangé) ; le défilement au doigt ; le clic qui ouvre la fenêtre (étape 13).

**Tests.** Unitaires `calendar-layout` (+5) : heure au quart d'heure, créneau tracé dans les deux sens, déplacement qui garde la durée et la grille, minuit = lendemain, **heure d'été** (déplacé au 28 mars 2027 : mêmes heures, une heure de durée). E2E `lot-14b` « plan 14 » : tracé souris prérempli 16:00–17:30 sans écriture, Échap pendant le tracé, appui long au doigt (et défilement s'il bouge avant), double clic sur Enregistrer = une création, **déplacement au lendemain** avec aperçu, deux lignes et heures, base mise à jour (60 min gardées, envoi en attente vers Apple Calendar), série refusée avec sa raison, **refus du serveur** (message, bloc à sa place, base inchangée), lecture seule, clic simple qui ouvre toujours la fenêtre, axe.

**Non vérifié ici.** Le toucher réel sur iPad/iPhone (l'appui long est simulé par des événements de pointeur) ; Safari ; un conflit distant réel avec iCloud (le refus du serveur est simulé en fermant le calendrier) ; un rendez-vous qui traverse 2 h-3 h la nuit du changement d'heure (hors de la grille 6 h → minuit).

## Étape 15 — Agenda : chevauchements acceptés

**Existant (vérifié).** `findConflicts` (`src/lib/today.ts`) repérait les rendez-vous qui se chevauchent pour la semaine d'Aujourd'hui (« SYLAS propose ») ; `busyBetween` (`src/domains/calendar/events.ts`) prévenait « Tu as déjà… » en plaçant une tâche. Aucun moyen de dire « c'est voulu » : un chevauchement accepté alertait pour toujours, et rien n'alertait en créant ou en déplaçant un rendez-vous.

**Ce qui change.**

- **Une exception pour une paire précise d'occurrences** (`src/lib/overlaps.ts`, pur) : chaque occurrence est désignée par sa sorte, son élément et **ses deux heures** (`event:<id>@<début>/<fin>`) ; une date d'une série a donc la sienne. « Garder les deux cette fois » enregistre **cette seule paire** (table `overlap_acceptances`, migration **0061**, sans titre ; actions `calendar.overlap.accept` et `calendar.overlap.reactivate`, refusées à un proche ; une IA propose, Alex valide).
- **Réévaluée si les horaires changent** : une heure modifiée fait une autre paire, qui alerte à nouveau.
- **La salle reste occupée pour un tiers** : garder Salle 18–19 h et l'appel au garagiste 18 h 20–18 h 25 ne libère rien ; **une réunion à 18 h 22 alerte encore** (avec l'appel), et « Tu as déjà… » cite toujours la salle.
- **Au chevauchement, trois choix avant d'écrire** : en créant (« + Nouvel événement », tracé sur la grille) ou en déplaçant à la souris, « **Garder les deux cette fois** » (enregistre et garde la paire), « **Déplacer** » (on choisit une autre heure ; rien n'est écrit), « **Annuler** » (rien n'est écrit).
- **Activité flexible** (reliée à une habitude, ou dans la casquette Sport) : pas de blocage, un **avertissement discret** dans la liste de la semaine.
- **Liste de la semaine** sous la grille (elle ne la pousse pas pendant un geste) : chaque chevauchement avec « Garder les deux cette fois » et « Déplacer » (ouvre la fenêtre du rendez-vous) ; les paires gardées repliées, avec **« Réactiver l'alerte »**.
- **Aujourd'hui** : la semaine et « SYLAS propose » ne comptent plus une paire gardée.
- **Non touchés** : le conflit de versions avec Apple Calendar (`ConflictPanel`) et les conflits hors ligne.
- Au passage, trois tests qui dépendaient de l'heure du jour : la ligne imminente du fil (étape 10) quand une autre ligne commence avant la visio, le bouton « Fait » d'une tâche passée qui porte aussi son titre, et les créations des étapes 13 et 14 qui peuvent tomber sur un rendez-vous existant (elles gardent alors les deux).

**Tests.** Unitaires `overlaps` (7) : la paire gardée et elle seule, réunion à 18 h 22, réévaluation à l'heure changée, flexible, **deux occurrences d'une même série** (garder un lundi ne vaut pas le suivant), annulé / journée entière / bord à bord, clé sans titre, semaine d'Aujourd'hui ; intégration `chevauchements` (2) : garder deux fois = une ligne et un événement, sans titre en base, salle toujours occupée pour un tiers, réactiver, refus d'une clé inventée, d'un proche et d'une IA seule ; E2E `lot-14b` « plan 15 » : flexible discret, garder, réunion à 18 h 22 qui alerte encore (sans la salle flexible), Annuler et Déplacer sans écriture, Garder qui enregistre la paire, réactiver, réévaluer après changement d'heure, déplacement à la souris qui propose les trois choix, axe.

**Non vérifié ici.** Safari ; une tâche à heure fixe (non placée dans l'agenda) dans la liste de la semaine de l'agenda — elle y entre dès qu'elle est placée, comme un rendez-vous ; les chevauchements d'une semaine à l'autre (la liste couvre la semaine affichée).

## Étape 16 — Semaine et arbitrage

**Existant (vérifié).** `WeekPanel` (`src/components/today/week.tsx`) montrait sept colonnes, la légende des casquettes et « Aujourd'hui » en bleu pâle ; un conflit s'écrivait en étiquette (« Conflit : A / B »). « SYLAS propose » (`conflictSuggestion`, `src/lib/today.ts`) nommait seulement un **jour** presque libre et renvoyait vers l'agenda (« Arranger dans l'agenda ») : aucun créneau précis, aucun aperçu, rien à cliquer sur place. Les rendez-vous n'étaient pas teintés, et une échéance ne se distinguait d'un rendez-vous que par un bord en tirets.

**Ce qui change.**

- **Présentation (maquette M2)** : chaque rendez-vous est teinté de sa casquette, bord gauche franc, l'heure au-dessus ; les **échéances** passent en tête de colonne, sur fond ambré (« Échéance · … ») ; les rendez-vous en conflit sont **encadrés en rouge** et portent « · conflit » à côté de l'heure (l'étiquette « Conflit : A / B » reste, trois au plus par jour puis « + N autres conflits »). La proposition reste en bas.
- **Un créneau précis, avec aperçu** : la proposition nomme le rendez-vous à déplacer et un créneau où il tient **entier** — le jour le moins chargé d'ici dimanche, **à la même heure** si elle est libre, sinon au premier créneau libre entre 8 h et 20 h (pas de 30 min), à défaut plus tard le jour même ; jamais un créneau qui commence dans moins d'un quart d'heure. Le créneau apparaît **en pointillés** dans sa colonne (« Proposé · 15:30 – 16:00 ») : rien n'est encore déplacé.
- **Qui bouge** : une activité **flexible** (habitude, casquette Sport) avant un rendez-vous — l'appel pendant la salle déplace la salle ; sinon le second rendez-vous. **Ne bougent jamais d'ici** : une série récurrente, un calendrier en lecture seule, le créneau d'une tâche planifiée, et un rendez-vous dont l'envoi vers Apple Calendar est **en échec ou en conflit de synchronisation** (`eventsWithSyncTrouble`) — un nouvel horaire passerait par-dessus la décision à prendre dans Réglages › Agenda. La proposition dit alors pourquoi, sans bouton « Déplacer ».
- **« Déplacer » revérifie au clic** (`/api/agenda/occupation`) : un rendez-vous arrivé depuis l'affichage sur le créneau arrête tout (« Ce créneau n'est plus libre : … ») ; sinon `PATCH /api/calendar/events/:id` (`calendar.event.update`, qui met l'envoi en attente comme tout déplacement). Un refus ou une panne du serveur : message, **rien n'a changé**. Le message reste affiché même quand la proposition disparaît au rafraîchissement.
- **« Laisser » sépare deux gestes** : « **Ignorer cette proposition** » (le chevauchement **reste signalé** dans la semaine et l'agenda ; la proposition passe au conflit suivant — table `overlap_suggestion_dismissals`, migration **0062**, sans titre ; action `calendar.overlap.dismiss_suggestion`, permise à une IA puisqu'elle ne change rien à l'agenda) et « **Accepter ce chevauchement** » (l'action de l'étape 15, `calendar.overlap.accept` : la paire n'est plus signalée). « Ouvrir l'agenda » reste là.
- **Non touchés** : les conflits de synchronisation avec Apple Calendar (`ConflictPanel`, boîte d'envoi) ; la liste des chevauchements de l'agenda (étape 15).

**Tests.** Unitaires `today` (+8) : créneau à la même heure le jour le plus libre, premier créneau libre dès 8 h, **appel pendant la salle** (la salle bouge), **série récurrente** (l'autre bouge, ou rien), **lecture seule** et **conflit de synchro** (rien à déplacer), **troisième rendez-vous** (les trois encadrés, créneau qui les évite tous, repli le jour même), ignorer ≠ accepter, marge d'un quart d'heure ; intégration `chevauchements` (+2) : ignorer deux fois = une ligne et un événement sans contenu, ignorée n'est pas acceptée, refus d'un proche ; envois en échec ou en conflit repérés. E2E `lot-14b` « plan 16 » : texte et heure du chevauchement, conflit encadré, aperçu en pointillés, axe ; **échec distant** (502 simulé : message, base inchangée) ; **revérification au clic** (un rendez-vous posé sur le créneau entre l'affichage et le clic) ; Déplacer au créneau montré, conflit disparu ; Laisser › Ignorer (alerte gardée) puis Accepter (alerte retirée) ; **calendrier en lecture seule** puis **série** (raison écrite, pas de bouton) ; téléphone 390 px sans débordement.

**Non vérifié ici.** Un vrai envoi vers iCloud après « Déplacer » (l'envoi part en attente, comme un déplacement à la souris) ; Safari ; un chevauchement qui traverse minuit.

## Étape 17 — Hall of Fame (bandeau)

**Existant (vérifié).** Sur Aujourd'hui, `Panel` « Hall of Fame » : une rangée horizontale de cartes textuelles claires de 200 px (`.trophy-row`), les quatre derniers trophées, « Il y a un an » (trophées seulement) et l'idée du mois ; liens vers `/hall-of-fame#trophee-…`. Pas de photo, ni voyage, ni billet, ni ligne cochée. Sur la page Hall of Fame, l'encadrement de la cible reposait sur `:target`, que la navigation de l'application (`history.pushState`) ne met pas à jour. La bucket list n'avait pas d'ancre par ligne.

**Ce qui change.**

- **Bandeau bleu nuit (maquette M2)** : cartes avec **photo ou visuel neutre** (un signe par sorte), **étiquette dorée** (« Trophée · 12 déc. », « Voyage · septembre »), **légende blanche** ; le **souvenir d'il y a un an en premier**, plus large et **bordé d'or** (« Il y a un an aujourd'hui », ou « Il y a un an · 16 déc. » à trois jours près) ; la carte suivante **dépasse du bord** (largeurs en pourcentage sur téléphone, défilement aimanté au doigt) ; « Tout le Hall of Fame ». Huit cartes au plus, l'idée du mois en dernier. Rien d'inventé : sans souvenir, une phrase le dit.
- **Les souvenirs viennent de la frise de vie** (`lifeTimeline`, rien n'est recopié) : trophées, billets, voyages et lignes cochées. Sélection pure dans `src/lib/hall-band.ts`.
- **Ouvrir selon le type** : un trophée → sa fiche (`/hall-of-fame#trophee-…`) ; un billet → `/hall-of-fame/billets#billet-…` ; une ligne cochée → `/hall-of-fame/bucket-list#ligne-…` (ancre ajoutée) ; un voyage → **son album** (`/voyages/…#photos`) s'il a des photos, sinon sa fiche.
- **Photo** : la couverture du voyage, ou pour un trophée « nouveau pays » celle d'un voyage passé par ce lieu ; servie par la route gardée des voyages (`/api/voyages/photos/…`, seule une photo rattachée à un voyage). **Sans le module Voyages : ni voyages ni photos dans le bandeau.** Une photo refusée (accès, Immich absent) garde le visuel neutre, avec « Photo indisponible », même quand l'erreur arrive avant l'hydratation.
- **Ancres** (`TargetMark`) : sur Hall of Fame, Billets et Bucket list, l'élément visé est encadré (`data-target`), ramené au centre et reçoit le focus, **à chaque ouverture**, rechargement ou non.

**Tests.** Unitaires `hall-band` (5) : souvenir d'il y a un an en premier, à trois jours près (photo à égalité), rien de souligné sans souvenir, huit cartes au plus, 29 février, étiquettes de la maquette ; intégration `hall-of-fame` (+1) : fiche précise de chaque sorte, photo d'un voyage et d'un trophée « nouveau pays », album quand il y a des photos, rien de Voyages quand le module est coupé ; E2E `lot-14b` « plan 17 » : couleurs (fond, or, blanc), souvenir d'il y a un an en premier, **photo refusée** (visuel neutre, aucune image cassée), **sans photo**, axe ; **clavier** (Entrée → fiche encadrée et focalisée), **retour**, **seconde ouverture sans rechargement** (ligne de la bucket list encadrée), album du voyage, « Tout le Hall of Fame » ; **téléphone tactile** (carte suivante qui dépasse, rangée qui glisse, toucher qui ouvre), sans débordement. Le parcours « dix cycles » de l'étape 07 ouvre toujours un trophée depuis le bandeau.

**Non vérifié ici.** Une vraie photo d'Immich (aucun Immich dans les tests de bout en bout) ; Safari et un vrai glissé au doigt (le défilement est simulé). La maquette M1 n'est pas jointe.

## Étape 18 — Socle des douze fenêtres

**Existant (vérifié).** Le fil ouvrait un `Dialog` (`src/components/dialog.tsx`) : titre, sous-titre « sorte · heure », une liste de faits composée par la page au rendu, un lien principal, et selon le cas l'habitude, Vacances ou la concentration. Pas de badge ni de croix, pas de « Lié dans SYLAS », rien de relu à l'ouverture, aucune adresse : pas de lien direct, « précédent » quittait la page, pas d'erreur ni de reprise. Aucune structure commune aux douze fenêtres de M6.

**Ce qui change.**

- **Une fiche typée** (`src/lib/fiche.ts`, pur) : badge, titre, date, détails, « Lié dans SYLAS » (une adresse ou une autre fiche), deux actions au plus (un lien, ou l'appel d'une route existante). Chaque sorte la remplit ; les étapes 19 à 22 enrichiront les variantes.
- **Une seule fenêtre** (`FicheHost`, `src/components/today/fiche-dialog.tsx`, maquette M6) : carte blanche sur voile gris, badge en haut à gauche, croix à droite, titre puis date, détails en deux colonnes, rangées bordées avec chevron, action principale bleue et seconde.
- **Adaptateurs de lecture** (`src/domains/cockpit/fiches.ts`) et **route** `GET /api/aujourdhui/fiches/[ref]` : rendez-vous (une date d'une série a ses heures), tâche, mail, colis, **relus à l'ouverture** ; session d'Alex exigée, module coupé → « Verrouillé », élément disparu → « Cet élément n'existe plus », autre panne → message et **« Réessayer »**. Ce que le fil sait déjà s'affiche aussitôt, et reste lisible pendant une panne ; l'habitude du rendez-vous et le lien Vacances viennent du fil. Les prises et la séance gardent la fiche du fil, sans donnée de santé (étape 20).
- **L'adresse porte la fiche** (`?fiche=tache:<id>`) : **lien direct** (s'ouvre au chargement ; la croix retire le paramètre sans ajouter d'entrée d'historique), **« précédent »** ferme, une fiche **ouverte depuis une autre** (« Tâche parente ») se referme sur la première. Échap, la croix et un clic sur le voile ferment ; le **focus** revient sur la ligne, la page **ne défile pas**, aucun voile ne reste. La fiche se lit dans l'adresse elle-même : un clic arrivé pendant l'hydratation ouvrait l'adresse sans ouvrir la fenêtre.
- Une action qui écrit (« Marquer faite », cocher l'habitude) ferme la fiche et rafraîchit le fil.

**Tests.** Unitaires `fiche` (3) : références (dont une date de série, et tout ce qui est refusé), fusion (la fiche relue prime, liens du fil ajoutés sans doublon, habitude en seconde action), fiche composée depuis le fil ; intégration `fiches` (4) : visio (lien https seulement), date de série et date inventée, tâche faite d'ici ou en concentration puis sans action une fois finie, mail avec résumé et « Répondre », colis sans suivi, module coupé, élément introuvable. E2E `lot-14b` « plan 18 » : badge, croix, date, détails, rangées, deux actions, axe ; **Échap** (adresse rendue, focus sur la ligne, défilement inchangé, aucun voile) ; **enchaînée** puis **historique** (deux « précédent ») ; **clic sur le voile** ; **lien direct** ; **erreur puis reprise** (lecture coupée, contenu du fil visible, « Réessayer ») ; écriture qui ferme ; **introuvable** et **verrouillé** ; téléphone 390 px. Les parcours existants du fil (fenêtre au clavier, concentration, Vacances) passent par la nouvelle fenêtre.

**Non vérifié ici.** Safari et un vrai toucher ; les douze variantes de M6 (étapes 19 à 22). M6 est l'artboard « Version 2 — Fenêtres » du canevas.

## Étape 19 — Réunions, anniversaires et voyages

**Existant (vérifié).** La fenêtre de l'étape 18 relisait un rendez-vous (lieu, casquette, calendrier, notes) et offrait « Rejoindre la visio » quand son lieu était un lien https. Les anniversaires d'« À savoir » menaient à la fiche du contact, sans fenêtre. Un voyage n'avait pas de fenêtre ; un rendez-vous de vacances sur Aujourd'hui montrait son créneau et un lien vers Vacances. Données disponibles : invités et rappels dans l'objet iCalendar (`ATTENDEE`, `VALARM`), personnes du carnet reliées au rendez-vous (`eventPeople`), liens d'éléments (`item_links` : mails, notes, documents) ; date de naissance (année facultative), dernier échange, idées de cadeau et champs libres d'une fiche ; billets d'un voyage (heures enregistrées à l'heure de Bruxelles), checklist, plan de mode absence.

**Ce qui change.**

- **Visio** (depuis le fil, et toute fenêtre de rendez-vous dont le lieu est un lien https) : lien et son domaine écrits en clair, invités (personnes du carnet, puis « + N autres invités »), ordre du jour (la description, coupée à 400 caractères), rappel (« 10 minutes avant », lu dans l'invitation) ; « Lié dans SYLAS » : mails, notes et documents reliés, contacts invités, la semaine. **« Rejoindre la visio »** (https seulement, nouvel onglet, sans référent). **« Préparer avec SYLAS »** ouvre une conversation neuve de l'Assistant avec une question **prête à relire, jamais envoyée seule**, qui désigne le rendez-vous par son heure **sans recopier son titre ni son ordre du jour** (souvent un contenu externe) : l'Assistant lit le rendez-vous lui-même, et une conversation qui lit un contenu externe perd ses actions (ADR 0017). Assistant coupé ou sans clé : l'action est **omise avec sa raison écrite**.
- **Anniversaire** (depuis « À savoir ») : « Sam a 31 ans » seulement si l'année est connue (sinon « Anniversaire de Lou »), dernier échange, idées notées, précédent cadeau et adresse lus dans les champs libres de la fiche (« Cadeau… », « Adresse » ou « Ville ») ; liens vers la fiche du contact et le prochain rendez-vous avec lui. **« Écrire un message »** ouvre un brouillon dans la fenêtre, à copier : rien ne part. **« Rappeler plus tard »** crée une tâche (« Souhaiter l'anniversaire de Sam », demain si c'est aujourd'hui, sinon le jour même) par l'action existante `tasks.create` ; la fenêtre reste ouverte, dit « Rappel noté pour … » et retire le bouton (pas de second rappel d'un double clic).
- **Voyage** (dans Vacances seulement : bouton « Départ » sur `/voyages`, « Fiche du départ » sur la page du voyage) : destination, **trajet** — le premier transport avec une heure, départ à l'heure de Bruxelles, arrivée **à l'heure du pays d'arrivée** et à celle de Bruxelles (`src/lib/time-zones.ts` : pays à un seul fuseau ; ailleurs, SYLAS le dit au lieu de deviner) —, **maison** (le plan de mode absence s'il est validé, sinon « Pas de mode absence prévu (rien ne se déclenche sans ta validation) » ; **la lecture ne commande rien**), checklist ; liens vers le billet, son mail, l'itinéraire et la carte ; **« Ouvrir le voyage » / « Checklist »**. Sans billet : « Aucun billet de transport avec une heure ». **Sur Aujourd'hui**, un créneau de vacances garde sa lecture seule (badge « Vacances », « Ouvrir dans Vacances » en action principale, rien d'autre) et une fiche de voyage ouverte là renvoie vers Vacances (`FicheHost` reçoit les sortes de son espace).

**Tests.** Unitaires `fiche` (+4) : rappels d'une invitation (relatifs au début seulement), libellés, question de l'Assistant sans titre, fuseaux d'un pays (et ceux qu'on ne devine pas), lien du fil non répété ; intégration `fiches` (+4) : visio complète (invités, ordre du jour, rappel, note et contact liés ; assistant coupé, sans clé, puis avec), créneau de vacances, anniversaire complet puis partiel (sans année, sans échange) et sans date, voyage sans billet, Bruxelles → Lisbonne (deux fuseaux), pays à plusieurs fuseaux, **aucun événement écrit par la lecture**. E2E `lot-14b` « plan 19 » : visio depuis le fil (lien externe vérifié, action omise et sa raison, puis l'Assistant avec la question prête et « précédent » qui rouvre la fenêtre), visio partielle ; anniversaire depuis « À savoir » (brouillon copié, rappel noté une fois), partiel à 390 px ; voyage depuis Vacances (deux fuseaux, Checklist puis « précédent »), sans billet, et renvoyé vers Vacances depuis Aujourd'hui ; axe. Les parcours des lots 3 et 14B ouvrent maintenant l'anniversaire en fenêtre.

**Sources manquantes.** L'**heure d'enregistrement** d'un vol n'est gardée nulle part (non affichée plutôt qu'estimée). Le **précédent cadeau** et l'**adresse** n'ont pas de champ propre dans le carnet (lus dans les champs libres). Un **billet n'a pas de fuseau** : ses heures sont enregistrées à l'heure de Bruxelles, et un aller depuis l'étranger serait lu comme parti de Bruxelles. Une **note de réunion** ne se crée pas encore depuis la fenêtre (seules les notes déjà reliées apparaissent). Maquettes M1 et M8 non jointes.

**Non vérifié ici.** Une vraie invitation Google ou Microsoft (rappels et invités sont posés dans l'objet iCalendar de test) ; Safari ; la copie dans le presse-papiers d'un iPhone.

## Étape 20 — Séances, rendez-vous médicaux et prises

**Existant (vérifié).** Sur Aujourd'hui, la ligne « Prises de 08:00 » et la séance du jour ouvraient la fenêtre générique de l'étape 18 (heure, rien d'autre) ; un rendez-vous médical s'ouvrait comme n'importe quel rendez-vous (titre neutre, aucun détail). Données disponibles : créneaux du jour (`daySchedule`, noms seulement avec le trousseau), « C'est pris » pour un créneau (`confirmSlot`, sans reconfirmation, stock ajusté), historique des prises ; rendez-vous médicaux reliés à un événement d'agenda (soignant, motif et notes chiffrés) ; rotation des séances (`rotationState`), séances passées et leur ressenti, forme du jour (niveau et raisons). La reconfirmation de 30 minutes gardait le dossier santé, pas les fenêtres d'Aujourd'hui.

**Ce qui change.** Une fenêtre de santé ne montre son **détail médical** (noms, doses, consignes, soignant, motif, forme du jour) qu'avec une **reconfirmation de moins de 30 minutes** ; sinon, et **dès qu'elle expire fenêtre ouverte**, ce détail disparaît et un encadré propose « Déverrouiller » (la reconfirmation existante, sans fermer la fenêtre). Chaque ouverture avec le détail est notée à l'audit (`health.record_viewed`, page « fenetre »). Le reste — heures, nombres — reste lisible.

- **Prise** (`prises:<jour>T<heure>`, depuis la ligne du fil) : créneau exact (« ce soir à 21:00 »), à prendre et déjà noté ; avec le détail, par traitement : dose, consigne, stock (jours restants), **suivi sur 14 jours** (prises notées, sautées), état. Liens : Liste de courses, détail et historique des prises. **« C'est pris »** et **« Pas ce soir »** (« Pas cette fois » avant 17 h, nouvelle route `/api/medical/slots/saute`) : le créneau est relu tel qu'il est prévu ce jour-là (sinon introuvable), chaque traitement est **verrouillé** avant de vérifier qu'aucune prise n'est notée, et une prise déjà notée n'est jamais réécrite — deux appuis, ou « C'est pris » puis « Pas ce soir », n'en notent qu'une. Tout noté : actions omises, raison écrite.
- **Rendez-vous médical** (la fenêtre d'un rendez-vous relié à `health_appointments`) : badge « Santé », adresse, météo (le jour même), puis avec le détail soignant et spécialité, motif, « À dire » (notes) ; liens : documents et notes reliés, rendez-vous médicaux du dossier. **« Itinéraire »** (carte externe) ; **« Déplacer »** ouvre le rendez-vous (omis, avec sa raison, s'il est en lecture seule ou récurrent).
- **Séance** (`seance:<jour>`, depuis la carte du fil) : exercices de la séance de la rotation, « La dernière fois » (date, durée, ressenti, version allégée), forme du jour (avec le détail) et version allégée proposée quand la forme est basse. Liens : Plan (jours d'entraînement), Progrès (temps par semaine). **« Démarrer la séance »** ; omis, avec sa raison, si la séance du jour est déjà faite (pas de double séance).

**Tests.** Unitaires `fiche` (+1) : références `seance:` et `prises:`, identifiants refusés. La règle d'autorisation des actions santé compte « Pas ce soir » parmi celles qui ne demandent pas de reconfirmation, comme « C'est pris » (`actions.test.ts`). Intégration `fiches` (+3) : prise verrouillée puis ouverte (audit), double « C'est pris » = une prise, « Pas ce soir » après coup ne réécrit rien, stock 10 → 9, créneau tout noté sans action, créneau inconnu ; « Pas ce soir » sans toucher au stock ; rendez-vous médical verrouillé (adresse et météo seules) puis ouvert ; séance (dernière fois, forme seulement avec le détail, séance faite → pas de « Démarrer »). E2E `lot-14b` « plan 20 » : prise depuis le fil, détail masqué puis déverrouillé, **expiration fenêtre ouverte**, double clic = une prise, lien direct tout noté ; rendez-vous médical verrouillé puis ouvert ; séance par lien direct ; 390 px ; axe. Le parcours « plan 16 » ignore jusqu'à 30 propositions étrangères (douze ne suffisaient plus un samedi soir).

**Sources manquantes.** Le **nombre de séances d'une ordonnance** (kiné) n'est enregistré nulle part : non affiché. Le **prescripteur** d'un traitement n'est pas modélisé. Le **matériel** d'une séance de salle n'existe pas (seuls vélos et chaussures). **« Déplacer » une séance de la rotation** n'a pas de sens tant que la rotation suit les jours d'entraînement : omis, avec la raison (« change-les dans Sport › Plan »). Maquettes M1 et M8 non jointes.

**Non vérifié ici.** Safari et l'iPhone ; une vraie séance d'Apple Santé ; la météo réelle (servie par un faux service dans les tests).

## Étape 21 — Colis, factures et dossiers projet

**Existant (vérifié).** La fenêtre « Colis » de l'étape 18 ne relisait que les colis encore ouverts (un colis livré hors délai de retour devenait introuvable), sans « Marquer reçu » ; l'état d'un colis se corrigeait dans Mails, et `setParcelStatus` ignorait déjà un état inchangé. Une facture à date ouvrait la fenêtre générique d'un mail. Un projet de Tâches (« Subside 2027 ») n'avait ni date de dépôt ni montant, et la fenêtre d'une tâche n'en donnait que le nom. Données disponibles : colis (marchand, commande, transporteur, suivi, dates, retour) et mails qui les ont faits ; lignes de commandes Amazon de l'export déposé ; texte des mails ; budget du mois par casquette (Actual) ; transactions de la banque ; tâches, liens et annexes d'un projet.

**Ce qui change.**

- **Colis** (fil, « À savoir », « Colis suivis » dans Mails) : créneau (au jour près), contenu et prix quand la commande est dans l'export Amazon, commande, transporteur, numéro de suivi, retour possible ou délai fini ; liens vers les mails de commande et d'expédition. **« Suivre le colis »** (https seulement, nouvel onglet) et **« Marquer reçu »** : deux appuis ne notent qu'une réception. Sans suivi, « Marquer reçu » passe en action principale et l'absence de suivi est dite. Un colis livré, retourné ou annulé reste lisible.
- **Échéance** d'une facture (fil, et l'échéance d'une facture dans les listes de mails) : date limite, montant, tiers, compte du bénéficiaire, communication structurée, budget restant du mois pour la casquette, état ; liens vers le mail reçu, la sortie déjà passée en banque avec cette communication, la tâche reliée. Montant, IBAN et communication sont **lus par des règles** dans le texte du mail (aucune IA) : une communication et un IBAN seulement si leur clé de contrôle est juste, un montant seulement s'il est seul « à payer » — sinon « non précisé dans le mail ». **« Marquer payée »** note un statut local (migration 0063, `mail_bill_payments`) et range le mail : **aucun virement, aucune transaction** ; deux appuis = une fois. **« Copier la communication »** copie le texte exact ; la fenêtre reste ouverte.
- **Projet** (une tâche du fil mène à son projet, et la liste des projets) : projet (casquette, projet parent), dossier, date de dépôt, tâches restantes (la plus proche d'abord), montant demandé ; liens vers les annexes, mails et notes reliés et la liste des tâches. **« Commencer »** ouvre la bonne tâche en concentration (la plus proche à échéance qui n'attend personne) ; **« Reporter »** demande une date dans la fenêtre et ne déplace que cette tâche. Une tâche répétée, un projet terminé ou sans tâche : action omise, raison écrite. Date de dépôt et montant demandé se notent sur la page du projet (migration 0063).

**Tests.** Unitaires (+4) : communication structurée (clé juste, fausse, étoiles, reste nul), IBAN (belge, étranger, clé fausse), montant (à la belge, « à payer » avant les totaux, ambigu, sans devise), références `echeance:` et `projet:`. Intégration `fiches` (+5) : colis complet (contenu, prix, suivi, mail) puis reçu deux fois = un événement, lisible après le délai ; échéance complète (budget, sortie retrouvée, payée deux fois = une ligne, un événement, aucune transaction) puis partielle, et un mail qui n'est pas une facture ; dossier complet (bonne tâche, Reporter) puis partiel (sans tâche, tâche répétée, terminé), dépôt et montant notés puis effacés. E2E `lot-14b` « plan 21 » : échéance depuis le fil (copie réelle dans le presse-papiers, double clic = une fois, plus dans le fil), partielle depuis la liste des factures et « précédent » ; colis depuis « À savoir » (suivi externe, double clic = une réception) puis sans suivi depuis « Colis suivis » ; dossier depuis une tâche du fil (Reporter), depuis la liste des projets (Commencer, « précédent » rouvre la fenêtre), partiel à 390 px ; axe.

**Sources manquantes.** L'**heure de livraison** d'un colis (les mails donnent un jour) ; le **moyen de paiement** d'une commande ; le **contenu et le prix** d'une commande hors de l'export Amazon (rien n'est lu dans les mails de commande). Une **facture en pièce jointe** n'est pas lue (seul le texte du mail l'est) ; le **compte qui paie** n'est pas choisi (le compte affiché est celui du bénéficiaire) ; SYLAS n'a pas encore de **sortie prévue** (prévision : étapes 25 à 27) — seule la sortie déjà passée en banque est retrouvée ; une facture n'a pas de **catégorie de budget** (le budget restant est celui de toute la casquette). La date de dépôt et le montant d'un dossier sont **saisis à la main**, sans lien avec les subsides de la fenêtre de projet ; un **échange administratif** du carnet n'est pas relié à un projet (seuls les mails reliés le sont). Maquettes M1 et M8 non jointes.

**Non vérifié ici.** Une vraie facture belge reçue par Gmail ou Outlook ; Safari et l'iPhone (presse-papiers compris).

## Étape 22 — Tâches, validations et mails

**Existant (vérifié).** La fenêtre d'une tâche (étape 18) donnait l'état, la durée, la casquette et le projet, avec « Marquer faite » et « En concentration » ; rien sur un montant, l'origine ou la répétition, et aucun report. Une tâche répétée calculait la suivante depuis l'échéance de celle qu'on coche : changer la date d'une seule occurrence déplaçait toute la série. La fenêtre d'un mail donnait le résumé, l'échéance et les pièces jointes, avec « Ouvrir le mail » et « Répondre » ; ni priorité, ni brouillon, ni projet, ni tâche liée. Les catégories proposées par Claude se validaient une par une (Finances) ; les écritures vers Actual abandonnées après dix essais ne pouvaient plus repartir. La maquette M6 (canevas « SYLAS — ergonomie et allègement ») précise les trois cas : « Payer la facture d'électricité », « Classer 12 transactions de novembre », « Feuille de match à renvoyer ».

**Ce qui change.**

- **Tâche** (fil, et « Tu attends » de « Qui attend quoi ») : échéance, montant (celui de la facture d'origine, ou de la transaction reliée), contexte, origine lue dans l'événement de création (« par toi », « par SYLAS (règle automatique) », « depuis le mail « … » », « répétition de la tâche précédente »), répétition ; liens vers la facture (sa fenêtre d'échéance), le mouvement en banque, la tâche, le projet et la concentration. **« Marquer faite »** et **« Reporter à demain »** (`/api/tasks/[id]/reporter`). Une tâche répétée ne déplace que **cette occurrence** : la date de la série reste dans `tasks.series_due_on` (migration 0064) et la suivante se calcule depuis elle ; une échéance changée depuis la tâche, elle, déplace la série comme avant. Une tâche faite ou annulée : actions omises, raison écrite.
- **Mail** (« On t'attend » de « Qui attend quoi », bouton « Aperçu » des listes de mails) : expéditeur, date et priorité, résumé, pièce jointe et sa **disponibilité** (supprimée chez le fournisseur, compte débranché), échéance, réponse prête ; liens vers le projet de la casquette, la tâche liée — ou **« Créer « … » »**, qui ne la crée **jamais deux fois** (`/api/mails/[id]/tache`) —, la fenêtre de la facture, les pièces jointes déjà rangées. **« Relire la réponse »** (omis avec sa raison sans brouillon) et **« Ouvrir le mail »**. **Aucun envoi** d'ici.
- **À valider** (carte « À valider » d'Aujourd'hui, Finances › À classer) : le lot de catégories que Claude propose sans les appliquer — provenance (budgets), heure, volume, sûres (au-dessus du seuil des réglages) et **à regarder** (nommées une à une, avec leur confiance), catégories, **coût IA** des appels qui ont fait le lot (« inconnu » s'il n'est pas retrouvé), écritures en échec ; liens vers la revue du mois et « Voir une par une ». **« Tout valider »** montre d'abord **le périmètre et les incertitudes**, puis valide **le seul lot montré** (une proposition arrivée entre-temps attend) ; une qui a changé entre-temps est un échec, pas une panne, et reste à voir une par une. **« Réessayer les échecs »** relance seulement les écritures vers Actual abandonnées (`/api/finances/ecritures`).

**Correctif trouvé en route.** Une action qui garde la fenêtre ouverte (« Rappeler plus tard » à l'étape 19, « Marquer payée » à l'étape 21, et ici « Créer la tâche », « Tout valider ») relisait la page aussitôt ; le routeur réécrivait alors l'adresse sans `?fiche=` — il ne connaît pas l'entrée d'historique ajoutée par la fenêtre — et la fermait dès la réponse : le message restait une fraction de seconde. La page n'est plus relue qu'à la fermeture de la fenêtre (`useAction` : `run(…, { refresh: false })`).

**Tests.** Unitaires (+2) : adresse `valider:classement`, titre de la tâche liée à un mail. Intégration `fiches-22` (+7) : occurrence reportée seule puis faite (la suivante revient à la date de la série), date changée depuis la tâche, tâche planifiée, faite ; tâche complète (facture, sortie retrouvée, origine, répétition) puis partielle ; mail complet (brouillon, projet, tâche liée créée deux fois en même temps = une) puis partiel (pièce jointe supprimée, compte débranché) ; lot complet (seul lot montré, un échec) puis les seules écritures en échec relancées, une fois. `fiches` : la tâche et le mail de l'étape 18 suivent les nouvelles actions. E2E `lot-14b` « plan 22 » : tâche depuis le fil (facture enchaînée, « précédent », report de la seule occurrence) puis depuis « Tu attends » ; mail depuis « On t'attend » (tâche liée d'un double clic = une, aucun envoi) puis depuis « Aperçu » (pièce jointe indisponible, « précédent ») ; lot depuis la carte « À valider » (périmètre avant confirmation, 390 px, un échec), puis depuis Finances (seule l'écriture en échec repart) ; axe.

**Sources manquantes.** SYLAS n'a pas de **sortie prévue** (étapes 25 à 27) : seul le mouvement déjà passé en banque est montré. Le **mode de paiement** d'une facture (« prélevé ou virement ») n'est connu nulle part. Les pièces jointes ne s'ouvrent pas depuis la fenêtre (seules celles déjà rangées dans Documents ont un lien) ; « indisponible » se déduit du fournisseur et du compte, sans essayer de télécharger. Le **coût IA** est celui des appels de classement autour du lot, pas celui de chaque transaction. Maquettes M1 et M8 non jointes.

**Non vérifié ici.** Un vrai passage du classement par Claude ; une écriture réelle dans Actual après « Réessayer » ; Safari et l'iPhone.

## Étape 23 — Habitudes et mesures

**Existant (vérifié).** L'historique (lot 14B) avait la grille, les trois périodes, la série et jusqu'à six petits graphes du **taux tenu** ; aucune quantité : une habitude était cochée ou non. Le titre restait « Historique des habitudes » quelle que soit la période ; le résumé prenait la meilleure série **en cours** des 14 jours, même pour l'année ; la légende « partiel » ne valait que pour l'année. « Mois » montrait les 30 derniers jours, pas le mois. Un jour sans coche était « pas fait », qu'on ait mesuré 0 ou rien du tout. La maquette M4 (« Version 3 — Habitudes, historique ») montre pages, minutes et heure du dernier écran, chacune avec son graphe et son unité.

**Ce qui change.**

- **Mesure par habitude** (Habitudes › Modifier, « Se mesure ») : en **pages** (cible par jour), en **minutes** (cible par jour, notées à la main ou lues dans **Apple Santé** — pleine conscience), ou à l'**heure du dernier écran** (« plus d'écran après HH:MM »). La cible est celle qu'Alex choisit : le formulaire ne propose aucune valeur, ni dix minutes ni dix pages (la règle « cochée seule par la pleine conscience » ne pré-remplit plus 10 non plus). Colonne `habits.measure`, table `habit_measures` (migration 0065), action `journal.habit.measure`, route `/api/journal/habitudes/[id]/mesure`, événement `habit.measured` (identifiant et « effacée », jamais la valeur).
- **Cinq états** : **fait** (vert foncé ✓ : cible tenue, ou coche d'Alex, qui gagne toujours), **à moitié** (menthe ½ : une partie de la cible), **pas fait** (gris : 0 mesuré, décoché, ou trop tard), **mesure absente** (pointillés « ? » : habitude mesurée sans rien de noté — ni réussie ni manquée, hors du taux), **pas prévu** (tirets) ; et **à venir** pour la fin du mois.
- **Après minuit** : l'heure du dernier écran se range sur la soirée qu'elle termine — 00 h 15 compte pour la veille, après 23 h 00, donc trop tard ; une moyenne de 23 h 30 et 23 h 10 vaut 23 h 20.
- **Historique** : titre « Habitudes · les 14 derniers jours / décembre 2026 / les 12 derniers mois » ; **Mois** = le mois civil en cours, jours restants « à venir » ; **Année** = les douze derniers mois, une case par mois (taux et moyenne). Résumé : taux, **meilleure série de la période** (plus la série en cours), jours sans mesure. Colonne **Série**. Légende des six états. **Trois graphes principaux** : les habitudes mesurées d'abord — barres par jour (ou moyenne par mois), ligne de cible, « N pages / min / h en moyenne », « Cible de 10 pages tenue X jours sur Y mesurés », jours sans mesure — puis le taux tenu des autres.
- **Apple Santé** : les minutes de pleine conscience ne se lisent qu'après une **reconfirmation** de moins de 30 minutes ; sinon le graphe dit « Masqué » avec « Voir les minutes », et les jours restent « mesure absente ». Chaque lecture est notée au journal d'audit (`health.record_viewed`, `page: habitudes`), sans valeur. Elles ne se notent pas à la main (une seule source) et n'apparaissent jamais sur Aujourd'hui.
- **Aujourd'hui** (et Santé, journal d'un jour) : jauge et quantité par ligne mesurée (« 5 / 10 pages », « Hier soir : 00 h 15 · trop tard »), **Noter / Corriger / Effacer** sur place.

**Tests.** Unitaires (+8) : 5/10 pages à moitié, 0 manqué, rien noté absent ; absent hors du taux ; coche prioritaire ; meilleure série sur la période ; cible de méditation configurée (5 min) ; 00 h 15 après 23 h ; moyenne d'heures ; mois incomplet (« à venir ») ; année ; schémas refusés. Intégration `habitudes-mesures` (+9) : pages notées puis effacées, dernier écran à 00 h 15, refus (habitude cochée, avenir, plus de 60 jours, mauvaise forme, négatif), Apple Santé sans trousseau (absent, rien lu, pas d'audit) puis avec (cible 5 min, une note d'audit sans valeur), aucun import iPhone (`source` toujours `alex`), mois et année, mesure gardée ou retirée. E2E `lot-14b` « plan 23 » : jauge et saisie à 00 h 15 sur Aujourd'hui, états de la grille, trois graphes et leurs unités, masqué puis visible après reconfirmation, mois (jours à venir) et année, 390 px sans débordement, axe ; le test d'historique suit le nouveau titre.

**Sources manquantes.** Aucun **raccourci iPhone** n'envoie l'heure du dernier écran : elle se note à la main, et un jour non noté reste « mesure absente ». Aucune source de **pages lues** (Livres, Kindle) : saisie. Les lignes nourries seules de la maquette (« Prises du jour », « Sport · séance prévue », « Social ») ne sont pas des mesures : Prises et Sport restent des coches (règles existantes), Social se coche. Maquette M1 non jointe.

**Non vérifié ici.** Des minutes réelles d'Apple Santé ; Safari et l'iPhone ; la saisie au doigt.

## Étape 24 — Concentration

**Existant (vérifié).** La page `/concentration` (lot 14B) avait le fond `#0F172A`, l'anneau cyan, la tâche, ses sous-tâches et liens, « Terminé », « Pause », « + 10 min » et un pied de page. Le minuteur **décrémentait une valeur locale** chaque seconde : un onglet en arrière-plan (horloges ralenties) ou une veille le mettaient en retard, un rechargement le remettait à zéro, et rien côté serveur ne savait qu'une séance était en cours. L'en-tête disait « une seule chose à l'écran » ; le pied comptait le total des mails à traiter et des notifications non lues, sans distinguer ce qui était arrivé pendant la séance. Aucune notification n'était réellement suspendue. La maquette M5 (« Version 3 — Mode concentration ») annonce « notifications coupées jusqu'à 15 h 05 · seuls les appels de tes favoris passent », « Ensuite : Kiné à 17 h (pars à 16 h 40) » et « Mis de côté pendant la concentration : 2 mails, 1 notification ».

**Ce qui change.**

- **Séance enregistrée** (`focus_sessions`, migration 0066 ; actions `tasks.focus.start`, `tasks.focus.change`, `tasks.focus.end` ; routes `/api/concentration`, `/api/concentration/[id]`, `/api/concentration/[id]/fin`). Le temps se calcule depuis une **échéance absolue** (ou des secondes figées en pause), corrigée de l'écart d'horloge de l'appareil, et se recalcule au retour d'un onglet caché, de la veille ou du cache du navigateur. Une seule séance ouverte : en commencer une autre clôt la précédente (« remplacée ») ; une autre tâche ouverte pendant une séance le signale avec « La reprendre ». Sur Aujourd'hui, le bouton devient « Mode concentration · en cours » et reprend la séance.
- **Pause, reprise, + 10 min** : une deuxième pause ou une reprise d'une séance qui tourne ne décale rien ; « + 10 min » à zéro repart de maintenant.
- **Zéro sans validation implicite** : le minuteur s'arrête sur 00:00, « Pause » disparaît, rien n'est coché ni clos. **Fin explicite unique** : « Terminé » clôt la séance et coche la tâche dans la même transaction, une seule fois (double clic ou deux onglets compris) ; « Arrêter la séance » clôt sans cocher.
- **Notifications** : pendant une séance (et un quart d'heure après sa fin prévue, ou une demi-heure de pause au plus), une notification poussée non critique est **retenue** (`notifications.push_held_at`) ; à la fin, une seule notification « Pendant ta concentration : N notifications » part, sans leur titre. L'en-tête ne le dit que si un téléphone est abonné et que les clés d'envoi existent ; sinon il ne parle pas de notifications.
- **Présentation** : badge casquette · projet, et date de dépôt quand le projet est un dossier ; heure de fin en haut ; en bas à gauche, ce qui vient ensuite et le **départ** quand un train réel est connu (iRail) ; en bas à droite, ce qui est **arrivé pendant la séance** (mails reçus, notifications créées, dont retenues) puis le total.

**Tests.** Unitaires (+4) : temps depuis l'échéance après dix minutes sans battement, zéro jamais négatif, pause figée, format. Intégration `concentration` (+8) : veille, pause et double pause, reprise, « + 10 min » en pause et à zéro, zéro sans tâche cochée, double « Terminé » simultané = une fin et une tâche faite, « Arrêter » sans cocher, remplacement, unicité, tâche introuvable ; notifications retenues (avertissement et briefing), critique qui passe, un seul message de fin sans titre, rien deux fois, séance oubliée ou pause trop longue qui ne retient plus ; mails reçus pendant la séance distincts du total. E2E `lot-14b` « plan 24 » (horloge simulée) : onglet caché puis veille de dix minutes, reprise après rechargement, pause figée malgré vingt minutes et un rechargement, « + 10 min », reprise depuis Aujourd'hui, autre séance signalée, zéro sans validation, double clic sur « Terminé » = une fin, 390 px, « Arrêter la séance » ; axe.

**Sources manquantes.** Aucune intégration avec le mode Concentration de l'iPhone : « seuls les appels de tes favoris passent » n'est pas affiché, SYLAS ne pouvant pas le confirmer. Le départ n'apparaît qu'avec un train réel (gare de départ réglée, rendez-vous dans une gare) ; aucune durée à pied ou en voiture n'est devinée. Les notifications d'autres applications ne sont pas touchées.

**Non vérifié ici.** Une vraie notification retenue puis annoncée sur l'iPhone (clés d'envoi absentes des tests) ; la veille réelle d'un Mac et Safari.

## Étape 25 — Prévision financière commune

**Existant (vérifié).** Le quatrième chiffre du bloc Finances d'Aujourd'hui, « Reste du mois », vaut entrées − sorties **déjà passées** (`month-flow.ts`) : ce n'est pas une prévision. Le solde additionne les budgets en état de marche, toutes casquettes confondues dès qu'il y en a plusieurs. Aucun calcul ne connaissait les mouvements à venir : ni les échéances datées dans Actual, ni les factures reçues par mail, ni les abonnements détectés (qui ne servaient qu'à la revue du mois). La page Finances (`overview.ts`) n'avait pas de prévision non plus. M7 range ses cartes « solde, prévu, entrées, sorties » ; Aujourd'hui (maquette de la page) « solde, entrées, sorties, prévu ». M1 n'est pas jointe.

**Ce qui change.** Un calcul, deux ordres de cartes ; aucun écran ne change encore (étapes 26 et 27).

- **Par périmètre** (`src/domains/finances/forecast.ts`) : la casquette d'un budget Actual (perso, Tigerstorm, Prêt…). Deux casquettes ne s'additionnent jamais ; une facture d'une casquette sans budget n'est versée nulle part et seulement comptée (`unassignedBills`).
- **Solde daté** : comptes ouverts du budget (pas les « hors budget »), au jour de la dernière synchro réussie — la plus ancienne si le périmètre a plusieurs budgets.
- **Mouvements à venir non rapprochés**, en centimes (`projection.ts`, pur) :
  - Actual : tout mouvement daté après la synchro (échéance planifiée) ;
  - factures reçues par mail avec montant et échéance (en retard de 30 jours au plus), ni notées payées ni retrouvées en banque par leur communication structurée — une facture en retard compte au lendemain du solde ; une sans montant lisible n'est pas comptée, seulement signalée ;
  - abonnements détectés, **estimés**, sauf si Actual annonce déjà le même bénéficiaire à quinze jours près (cinq jours à l'étape 25, élargi à l'étape 26 : voir plus bas).
- **Passé, reste à venir, fin de mois, 30 jours glissants** séparés ; les virements entre comptes du budget s'annulent, un virement vers un compte hors budget baisse le disponible sans être une dépense.
- **Sources et date de synchro** par périmètre ; une source en panne garde ses derniers chiffres, datés, et rend la prévision **partielle** ; un budget jamais lu n'est que nommé. États : module coupé, aucun budget, jamais synchronisé, prêt.
- **Cartes** (`forecastCards`) : ordre M1 `solde, entrées, sorties, prévu` et M7 `solde, prévu, entrées, sorties` ; chaque carte est **réelle** (« Solde au 19 décembre »), **prévue** (« Prévu au 31 décembre », « après 4 mouvements prévus ») ou **mixte** (« Entrées de décembre · dont 650,00 € encore à venir »).

**Tests.** Unitaires `finances-forecast` (+9) : 1 000 € + 200 € − 50 € = 1 150 € ; dépense de janvier seulement dans les 30 jours ; virements internes et vers l'épargne ; rien recompté avant la date du solde ; abonnement déjà annoncé par Actual ; deux ordres de cartes ; réel, prévu, mixte ; dates d'un abonnement. Intégration `finances-prevision` (+5) : perso et club séparés, comptes hors budget exclus, passé du mois, janvier dans les 30 jours et février nulle part ; facture comptée puis retirée quand la banque la montre (rapprochement), facture sans montant signalée, facture d'une casquette sans budget écartée ; abonnement détecté ajouté, celui qu'Actual annonce écarté ; panne partielle (solde daté, source en panne, budget jamais lu) ; module coupé, aucun budget, jamais synchronisé.

**Sources manquantes.** Les revenus attendus (salaire, versements de Prêt) ne sont prévus que si Actual les date à l'avance ; les abonnements ne détectent que des dépenses. Une facture notée payée mais pas encore vue en banque n'est plus comptée (un jour de retard au plus, la synchro bancaire tournant toutes les 8 heures). Les « récurrences confirmées » par Alex n'existent pas encore : les abonnements sont estimés. Les écrans viennent aux étapes 26 et 27 ; M1 non jointe.

**Non vérifié ici.** Un vrai budget Actual avec des échéances planifiées.

## Étape 26 — Page Finances

**Existant (vérifié).** `/finances` s'ouvrait sur le patrimoine net (courbe de douze mois, tous comptes « hors budget » compris : une autre mesure que le disponible), les budgets, « À classer », les dépassements, les banques et l'historique du budget. Aucune prévision, aucune vue par périmètre (le patrimoine prend les budgets « perso »), pas d'entrées et sorties mois par mois, pas de liste datée à venir ; les abonnements n'étaient visibles que dans la revue du mois.

**Ce qui change.**

- **En tête** : le mois et les comptes montrés, avec leur synchro (« Décembre 2026 · comptes Perso, synchronisés il y a 2 h ») ; le choix des **comptes** (un périmètre de l'étape 25 à la fois, `?comptes=`) ; quatre vues sans recharger (`?vue=` pour l'ouverture).
- **Vue rapide** : quatre cartes blanches **solde, prévu, entrées, sorties**, issues de `forecastCards(…, "finances")`, chacune marquée **réel**, **prévu** ou **réel + prévu** ; dessous, 62 % pour **neuf paires de barres** — cinq mois passés, le mois en cours (réel plein, reste à venir en teinte claire pointillée, libellé en gras), trois mois prévus après un trait vertical — avec légende, tableau pour les lecteurs d'écran et « pas de données » pour un mois sans transaction ; 38 % pour les **30 prochains jours**, datés et signés, avec leur source (Actual, facture reçue, abonnement estimé, virement).
- **Solde prévu** : le solde jour par jour du 1er du mois à la fin du mois suivant, trait plein jusqu'à la synchro puis pointillé, le creux à venir nommé avec ses causes (« Le creux du 2 janv. vient de Loyer et Assurance auto le même jour »), valeurs en tableau.
- **Catégories** : toutes les catégories du mois (dépenses passées), leur part, et l'écart à la moyenne des trois mois d'avant au-delà de 15 % ; ce qui reste prévu est dit à part.
- **Abonnements** : l'échéancier des abonnements détectés (prochaine date, rythme, paiements vus, montant), coût par mois et par an.
- **Gardés dessous** : patrimoine net, budgets, à classer (et « Valider les propositions de Claude »), dépassements, banques, historique.
- **Correctif de l'étape 25** : un abonnement détecté (payé d'habitude le 12) et l'échéance qu'Actual date au 2 pour le même bénéficiaire comptaient deux fois, l'écart toléré étant de cinq jours. Il est de quinze jours ; le test de bout en bout l'a trouvé.
- États : prévision partielle (source en panne, chiffres datés), première lecture en cours, aucun budget (« Commencer »), factures sans montant signalées.

**Tests.** Unitaires (+3) : trois mois prévus, solde jour par jour réel puis prévu, abonnement et échéance d'Actual du même bénéficiaire à dix jours d'écart comptés une fois. Intégration `finances-month` (+2) : six mois avec mois vides et un autre budget écarté ; toutes les catégories, un périmètre, une date limite. E2E `lot-14b` « plan 26 » : six mois réels (dont un vide) puis trois prévus, mois en cours distingué, tableau accessible, cartes dans l'ordre et leur nature, 30 jours, les trois autres vues, patrimoine et classement gardés, filtre de compte (Prêt puis Perso sans les chiffres de Prêt), 390 px, axe.

**Sources manquantes.** Les **récurrences confirmées** n'existent pas : l'échéancier montre les abonnements **détectés** (trois paiements réguliers au moins), dit comme tels. Les revenus attendus n'apparaissent que datés dans Actual. Le filtre porte sur un périmètre (casquette), pas sur un compte bancaire seul.

**Non vérifié ici.** Un vrai budget Actual ; Safari et l'iPhone.

## Étape 27 — Finances sur Aujourd'hui

**Existant (vérifié sur `727fe11`).** Le bloc d'Aujourd'hui (`components/today/finances.tsx`) montrait quatre tuiles — solde de tous les budgets additionnés, entrées et sorties du mois passées, reste du mois — et cinq catégories en barres d'une seule couleur, calculées à part (`listBudgets` + `monthFlow` sur tous les budgets). Ni le prévu de fin de mois, ni les mouvements à venir, ni l'accès bancaire de la maquette M1 ; perso et club additionnés, donc des chiffres différents de la page Finances. Le filtre par casquette ne touchait pas le bloc.

**Ce qui change.**

- **Données** : `todayFinance` (`src/domains/finances/today.ts`) reprend la prévision de l'étape 25 (`financeForecast`, `forecastCards(…, "aujourdhui")`) et les catégories du même `monthFlow` que l'étape 26, périmètre par périmètre. Aucun calcul nouveau : les deux pages disent les mêmes montants (test d'intégration et de bout en bout).
- **Ordre M1** : solde (neutre ; « Solde aujourd'hui » si la synchro est du jour, sinon « Solde au … »), entrées du mois (vert), sorties du mois (ambre), prévu à la fin du mois (bleu), chacun avec sa note (« dont … encore à venir ») et, pour les lecteurs d'écran, réel, prévu ou mêlé.
- **Gauche** : dépenses par catégorie, couleurs vérifiées (contraste, daltonisme) qui suivent le nom de la catégorie, montants écrits ; « Autres » et « À classer » en gris.
- **Droite** : les cinq prochains mouvements (30 jours), datés, signés, avec leur source, puis « N autres dans Finances » ; l'**alerte de renouvellement** de l'accès bancaire (le plus proche, 30 jours avant la fin, ou dès que la banque demande un nouveau consentement ; durée de l'accès dite).
- **Gardés** : le reste du mois (en détail sous le titre), le lien « à classer », l'encart « Brancher » sans budget, « Ouvrir Finances » vers le même périmètre.
- **Casquette** : un bloc par périmètre ; le filtre (dans le navigateur, sans relire) montre celui de la casquette ou de sa mère, sinon « Pas de budget pour cette casquette » — jamais les chiffres d'un autre périmètre. `?casquette=` montre le bon bloc dès le premier rendu.
- **Bloc absent, diagnostic** : il n'est absent que si le module Finances est coupé (Réglages › Modules). Sinon un état : aucun budget (Brancher), première lecture en attente, budget en panne (chiffres datés, avertissement), lecture impossible (message, recharger ; l'erreur est journalisée sans contenu). La version servie se vérifie par `deploy/diagnostic-version.sh` (étape 05).

**Tests.** Unitaires (+4) : libellés M1, périmètre selon la casquette, couleurs des catégories, accès à renouveler. Intégration `finances-aujourdhui` (+3) : mêmes centimes que les cartes de la page Finances et mêmes catégories, valeurs de M1, panne, module coupé, jamais lu, aucun budget. E2E `lot-14b` « plan 27 » : ordre et couleurs, comparaison avec `/finances?comptes=pret`, barres de couleurs distinctes, à venir signé, accès dans 23 jours, reste du mois, à classer, filtre de casquette (Prêt, sans filtre, casquette sans budget), panne, 390 px, axe.

**Sources manquantes.** La date d'un accès bancaire n'est connue que si Alex l'a notée (Réglages › Finances) ; sans elle, seule la demande de la banque déclenche l'alerte. Les mouvements à venir sont ceux de l'étape 25 (Actual daté, factures lues, abonnements détectés).

**Hors ligne.** La copie hors ligne (tâches, agenda, notes) ne contient aucune donnée financière, exprès ; le bloc n'existe qu'en ligne.

**Non vérifié ici.** Un vrai budget Actual et un vrai accès bancaire ; Safari et l'iPhone.

## Étape 28 — Projets : vue de pilotage

**Existant (vérifié sur `727fe11`).** `/hub` montrait les cartes `ProjectsPanel` (une par casquette professionnelle, bulles, trois chiffres de l'application branchée, « ouverts dans l'application »), dans l'ordre des casquettes, sans statut, sans favori, sans tri ni filtre ; ni prochaine action, ni personne attendue, ni éléments liés ; la source des chiffres n'était pas nommée (« chiffres : application pas encore branchée » seulement) et une application en erreur montrait ses anciens chiffres comme frais.

**Ce qui change.**

- **Statut et étoile** (`project_settings`, migration `202612191818_reglages_des_projets`) : actif, en attente, archivé ; favori. Changés dans la fenêtre du projet (bouton « Mettre en favori », menu « Statut du projet »), action `business.project.settings` (sur validation pour un agent, comme tout le module ; refusée à un proche). La casquette n'est pas touchée : un projet archivé garde son agenda, ses mails et ses tâches.
- **/hub** : `ProjectsPanel` réutilisé, avec filtres **Actifs** (défaut), **En attente**, **Archivés**, **Favoris**, **Tous**, et tri **Prochaine échéance** (prochaine action datée ou prochain rendez-vous) ou **Activité récente** ; favoris toujours d'abord. Les deux choix vivent dans l'adresse (`?projets=`, `?ordre=`) : ouvrir un projet (fenêtre) puis le fermer les garde.
- **Sur chaque carte** (vue complète) : prochaine action, prochain rendez-vous (90 jours), qui on attend (et combien d'autres), mails à traiter, documents et contacts liés (vers Mails, Documents et Contacts filtrés), et **Chiffres** : l'application et sa dernière lecture, ou « en erreur : derniers chiffres lus il y a … », ou « chiffres indisponibles ». Sans application branchée, la ligne n'apparaît pas : la carte le dit déjà (« Chiffres : application pas encore branchée. »). Libellés au-dessus des valeurs, pour garder la largeur d'une carte.
- **Contexte et projet de tâches** : la vue le dit — un projet est une casquette ; les listes de tâches sont dans Tâches › Projets.
- **Aujourd'hui** : seuls les projets actifs, favoris d'abord.
- **Requêtes** : le pilotage se lit en quatre requêtes, quel que soit le nombre de projets (test qui compte les requêtes pour deux et cinq projets).
- **Proches** : rien n'est accordé au rôle `sylas_member` (test : lecture refusée par PostgreSQL) ; `/hub` et la fenêtre restent réservés à Alex.

**Tests.** Unitaires (+6) : prochaine action, qui on attend, filtres et tri, schéma des réglages, droits (proche, agent, Alex). Intégration `projects-pilotage` (+3) : statut et étoile sans toucher la casquette, refus pour une catégorie du calendrier, événement sans nom ; rendez-vous, attente, éléments liés, nombre de requêtes constant ; proche refusé. E2E `lot-14b` « plan 28 » : carte de Volte (prochaine action, attente, liens), tri et filtre dans l'adresse, fenêtre (favori, statut) et filtres gardés à la fermeture, En attente en tête étoilé, Aujourd'hui sans le projet en attente, 390 px, axe.

**Sources manquantes.** Les prochaines actions viennent des tâches de la casquette ; un projet sans tâche ni rendez-vous le dit. Les contacts liés sont ceux rangés sous la casquette (pas encore les participants des rendez-vous).

**Non vérifié ici.** De vraies applications branchées (Parasport Manager, Prêt, Volte) ; Safari et l'iPhone.

## Étape 29 — Cartes Mes projets

**Existant (vérifié sur la branche de l'étape 28, `plan-28-pilotage-projets`).** Les cartes avaient bulles d'état, trois chiffres et leur tendance en mots (« en hausse », dite par l'application), et un lien CSS qui couvrait toute la carte : impossible d'y poser une autre cible. L'historique des indicateurs (`hub_metric_snapshots`, lot 14B) n'était lu que par la fenêtre du projet. La maquette M1 n'est pas jointe au plan : la carte suit sa description écrite.

**Ce qui change.**

- **En-tête** : initiale colorée (couleur de la casquette en bordure et en teinte, lettre sombre pour rester lisible), nom, sous-titre (l'application qui alimente la carte, ou « Sans application branchée »). **Seul l'en-tête ouvre le projet** ; le reste de la carte n'est plus couvert.
- **Trois chiffres au plus**, chacun avec sa courbe et son écart (« +3 (+8 %) ») sur **7 jours**, **1 mois** (défaut) ou **1 an**, au choix sur la carte sans recharger. Les chiffres viennent de l'historique du hub. **Un écart ne s'affiche que sur une série comparable** : un point connu au début de la période (à 10 % près : un jour sur 7, trois sur un mois, 37 sur un an) et un plus récent ; sinon la carte dit « pas d'écart : historique depuis le … », ou à défaut la tendance « selon l'application », ou « pas encore d'historique ».
- **Depuis la dernière visite** : ouvrir la fenêtre d'un projet note la visite (`project_settings.seen_at`, migration `202612191936_projets_derniere_visite`, action `business.project.seen`, `POST /api/projets/<casquette>/vu`, événement `project.seen` sans contenu ; une réouverture dans les cinq minutes ne compte pas). La carte dit ensuite « Depuis ta dernière visite (il y a 2 j) : 2 mails arrivés, 1 tâche faite, Fauteuils suivis +3. », « Rien de neuf depuis… », ou, jamais ouvert, « Première visite : rien à comparer pour l'instant ». Compté dans la requête existante : le pilotage reste à quatre requêtes, l'historique en ajoute une, quel que soit le nombre de projets.
- **Deux actions** par carte, selon le projet et les modules allumés : Tigerstorm « Noter un défraiement » (la fenêtre s'ouvre sur ce formulaire, `?action=defraiement`) ; Prêt « Noter un versement » (`?action=versement`) ; une application branchée « Demandes et tâches (n) » (méga hub) ; puis « Mails du projet », « Ajouter un sponsor », « Documents ». Un module éteint retire son action ; un proche n'a accès à rien de tout cela.
- **Aujourd'hui et /hub** montrent la même carte ; le pilotage de l'étape 28 reste sous la carte dans /hub.

**États.** Vide (aucun projet, ou aucun dans le filtre), sans application (sous-titre), application sans chiffre (« Aucun chiffre envoyé pour l'instant »), application en erreur (ligne Chiffres du pilotage), pas d'historique, première visite. Hors ligne, la visite n'est pas notée et rien ne casse. Aucun chiffre inventé : sans historique, ni courbe ni écart.

**Tests.** Unitaires (+11, `project-cards-29`) : écarts sur un an d'historique, historique trop court (aucun écart), lecture manquée dans la tolérance ou non, base à zéro, changement depuis la visite, résumé, actions par projet et par module, actions de fenêtre connues, visite interdite à une IA, carte assemblée. Intégration (+1, `projects-pilotage`) : visite notée une fois en cinq minutes, refus pour une catégorie, mails et tâches ajoutés et faits depuis (tâche faite puis rangée comprise), événement sans contenu. E2E `lot-14b` « plan 29 » : initiale, sous-titre, écart sur 1 mois puis 7 jours et 1 an avec un an d'historique fictif, première visite, carte sans application ni chiffre, clic hors de l'en-tête sans effet, actions de Tigerstorm, Prêt et Parasport Manager chacune seule, visite puis retour (« Rien de neuf ») puis une tâche ajoutée, Aujourd'hui, 390 px, axe. Les tests existants qui cliquaient au bas de la carte cliquent maintenant l'en-tête.

**Sources manquantes.** M1 (maquette non jointe). L'historique ne commence qu'au premier jour où l'application a été lue : sur la vraie base, les écarts sur un an apparaîtront avec le temps. Pas de lien direct vers l'application elle-même (son adresse n'est pas toujours connue).

**Non vérifié ici.** Les vraies applications (Parasport Manager, Prêt, Volte) ; Safari et l'iPhone.

## Étape 30 — Fenêtre projet commune

**Existant (vérifié sur la branche de l'étape 29).** La fenêtre partagée (`business/project-window.tsx`, ouverte par `@modal/(.)projets/[id]` dans `RouteDialog`, ou en page entière `/projets/<id>`) avait l'initiale, le lien des mails, le prochain rendez-vous, le choix de période, les notes et les courbes. Elle avait aussi un tableau à trois colonnes (Quoi, Échéance, Source), sans état ; les notes étaient au-dessus des chiffres. Les maquettes M2 et M3 (« Version 3 — Projet Tigerstorm / Prêt, ouvert », canevas « SYLAS — ergonomie et allègement ») servent de référence.

**Réouverture depuis /hub et Aujourd'hui : déjà réglée par l'étape 07, prouvée ici.** Avant d'écrire, une sonde a fait 32 cycles sur la version de l'étape 29 : ouvrir au clavier, fermer par Échap, la croix, le précédent du navigateur ou un clic sur le voile, au doigt, depuis /hub et depuis Aujourd'hui. Chaque réouverture a fonctionné, sans calque résiduel, et le focus est revenu sur la carte. Le constat du plan date de `337b077`, avant l'étape 07. Le code de fermeture n'est donc pas réécrit ; deux tests le gardent : `plan-07.spec.ts` et « plan 30 : dix cycles » ci-dessous.

**Ce qui change.**

- **Grande fenêtre blanche arrondie** (18 px) sur un voile gris plus marqué ; **en-tête teinté sur toute la largeur** de la couleur du projet ; **croix** (« Fermer ») en haut à droite. `RouteDialog` gagne la variante `project` ; l'historique des habitudes garde l'ancienne fenêtre.
- **Identité** : initiale, nom, sous-titre (profil du projet quand SYLAS le connaît — « Club » pour Tigerstorm, « Société » pour Prêt — puis les applications branchées). Pas de description inventée : un projet générique dit seulement ses applications.
- **Liens de contexte selon le profil et les modules** : Mails du projet, Documents, Notes ; pour une application branchée, ses demandes dans le méga hub et l'application elle-même (adresse web seulement, nouvel onglet) ; Finances pour le club.
- **Indicateurs d'en-tête** : prochain rendez-vous (ou « aucun d'ici 60 jours »), étoile et statut (étape 28).
- **Tableau Quoi / Échéance / Source / État.** L'état est calculé et dit en mots : En retard, Aujourd'hui, Demain, Dans n jours (7 au plus), Planifié, Sans échéance, En cours, On attend X, Nouvelle demande. Les tâches en attente ont maintenant leur ligne. La source mène à la liste de la tâche (Tâches › Projets) ou à la page de l'application (adresse web seulement). Sur téléphone, chaque ligne devient un petit bloc dont chaque case garde son intitulé.
- **Quatre indicateurs** : ceux des applications d'abord (valeur, courbe, écart seulement sur une série comparable comme sur les cartes, « selon <application> »), complétés par ce que SYLAS compte lui-même : Tâches ouvertes, En retard, Mails à traiter, Documents. Aucun chiffre inventé. Le choix 7 jours / 1 mois / 1 an n'apparaît que s'il y a un historique.
- **Notes** sous les indicateurs, repliées.
- Les blocs propres (défraiements, sponsors et subsides, versements) restent en dessous, inchangés : ils sont l'objet des étapes 31 à 34.

**États.** Vide (« Rien d'ouvert pour ce projet »), sans application (indicateurs de SYLAS et phrase qui le dit), application sans chiffre, pas d'historique, sans rendez-vous, module éteint (lien absent), hors ligne (la visite n'est pas notée, les formulaires disent que SYLAS ne répond pas : étape 07).

**Tests.** Unitaires (+6, `project-window-30`) : états d'une ligne, ordre, profil, liens selon les modules, adresse d'application refusée si ce n'est pas une adresse web. E2E `lot-14b` « plan 30 » :

- fenêtre de Volte (générique) : voile, croix au focus, quatre colonnes, chaque état, lien de source, quatre indicateurs, notes repliées sous les indicateurs ;
- Tigerstorm : profil, liens, rendez-vous ;
- page directe de Parasport Manager avec `?periode=1a` ;
- 390 px (fenêtre sans débordement, intitulés des cases) et axe ;
- « plan 30 : dix cycles » : dix ouvertures au clavier (fermées par la croix, Échap ou le précédent) puis dix au doigt, depuis /hub et Aujourd'hui, chacune sans calque ni élément inerte, le focus rendu à la carte.

Tests adaptés :

- `lot-07` : les notes sont repliées ;
- « fenêtre Prêt » de `lot-14b` : sans application, pas de choix de période. La vérification de `?periode=` est passée sur Parasport Manager.

**Sources manquantes.** Pas de description d'un projet dans SYLAS (« ASBL · foot en fauteuil électrique · Bruxelles » de la maquette) : à ajouter aux casquettes si Alex le souhaite. Classement et prochain match (Tigerstorm) : étape 31.

**Non vérifié ici.** Safari, l'iPhone réel.

## Étape 31 — Tigerstorm : club et défraiements

**Existant (vérifié sur la branche de l'étape 30).** Ce qui existait déjà :

- les défraiements d'Alex : plafonds par année et par régime en base (migration `0035`, sources officielles ou valeur donnée par Alex), journées, journées encore possibles, avertissement « au rythme actuel », saisie et correction du plafond ;
- les seuils fixés à 80 % et 95 % dans le code ;
- une projection même après une seule journée ;
- les années précédentes en une ligne de texte.

Il manquait : le classement dans l'en-tête, la ligne du club, et la distinction entre saison et année civile. La maquette M2 (« Version 3 — Projet Tigerstorm, ouvert ») sert de référence. **Aucun plafond légal n'en est tiré.**

**Ce qui change.**

- **En-tête crème, initiale orange** : la couleur de la casquette Tigerstorm (#EA580C) teinte l'en-tête commun de l'étape 30.
- **Description** écrite par Alex (« Ajouter une description », 160 caractères), rangée dans `project_settings.description`. Elle vaut pour tout projet. L'événement dit seulement qu'il y en a une.
- **Championnat · saison 2026-27** : le classement (« 3e sur 8 ») vient des indicateurs `club.ranking` et `club.ranking_teams` ; sans eux, « pas encore envoyé ».
- **Prochain match** : le prochain rendez-vous du club dont le titre contient « match ». Sinon, le prochain rendez-vous.
- **Le club · saison** : joueurs, coachs, matchs et présence, raccordés à **Parasport Manager** par les indicateurs `club.players`, `club.coaches`, `club.matches`, `club.attendance` (contrat SYLAS, section « Indicateurs du club »). C'est l'application de la casquette qui est lue d'abord, puis toute application allumée qui les envoie. Une case sans chiffre dit « pas encore envoyé ».
- **Deux calendriers** : la vie sportive suit la **saison** (septembre à août, `seasonOf`) ; les défraiements suivent l'**année civile** (« Mes défraiements 2026 · année civile », remise à zéro le 1er janvier quelle que soit la saison).
- **Jauges avec les deux seuils** du plafond (ambre, puis rouge), et « Alertes à 80 % et 95 % » sous chaque jauge.
- **Seuils réglables** par plafond (« Corriger le plafond et les alertes »), colonnes `warn_ratio` et `critical_ratio` (migration `202612192106_tigerstorm_club_defraiements`, 0,8 et 0,95 par défaut). La notification au passage d'un seuil suit ces valeurs. Corriger le montant sans toucher aux seuils les garde. Un plafond d'une nouvelle année propose les seuils de la précédente.
- **Projection seulement si elle est fiable** : au moins cinq journées notées et un mois écoulé dans l'année. Avant, la carte le dit.
- **Historique** : une petite barre par année civile, les précédentes puis celle en cours.
- **Plafond absent** (nouvelle année) : la carte le dit, rien n'est compté ni alerté, et le formulaire permet de le saisir.
- Saisie et corrections conservées : journées, retrait d'une journée, correction du plafond.

**Tests.**

- Unitaires (+10, `tigerstorm-31`) : saison à cheval sur deux années, remise à zéro au 1er janvier en pleine saison, seuils par défaut et réglés, passage d'un seuil réglé, projection trop tôt puis fiable, seuils ordonnés, chiffres du club (aucun, application de la casquette d'abord, application éteinte), classement en mots, reconnaissance d'un match, description.
- Intégration (+2) :
  - seuils gardés lors d'une correction, refus propre d'un ordre impossible, défauts d'un plafond neuf, notifications aux seuils choisis ;
  - description écrite, gardée, effacée, jamais dans l'événement.
- E2E `lot-14b`, test « plan 31 » :
  - saison et « pas encore envoyé », puis classement et ligne du club avec des indicateurs fictifs de Parasport Manager ;
  - description ;
  - deux seuils par jauge, historique par année ;
  - seuils réglés à 50 et 70 % ;
  - plafond supprimé puis ressaisi ;
  - affichage à 390 px, axe.

**Sources manquantes.** Parasport Manager n'envoie pas encore les indicateurs `club.*` : à ajouter de son côté, en suivant le contrat. Le titre d'un rendez-vous est le seul signe d'un match. La saison commence en septembre ; elle n'est pas réglable.

**Non vérifié ici.** Les vrais plafonds 2027 (à saisir par Alex au 1er janvier) ; Safari et l'iPhone.

## Étape 32 — Tigerstorm : finances du club

**Existant (vérifié sur la branche de l'étape 31).** Il y avait déjà :

- les sponsors et subsides du projet (`project_funding`, lot 14B), avec leurs totaux, la prochaine démarche et les lignes dépliables (conditions, depuis, jusqu'au, contact, notes) ;
- l'ajout et le retrait d'une ligne.

Il manquait le compte du club, la saison, la ventilation par origine, la séparation promis / accordé / encaissé, les tranches, le rapport, le renouvellement et les sources. La maquette M2 sert de référence.

**Ce qui change.**

- **Compte du club** : le budget d'Actual rangé sous la casquette du club. **Seul** ce compte compte : le compte personnel d'Alex (une avance, un remboursement) n'entre ni dans les revenus du club ni dans un rapprochement. Sans compte du club, revenus et dépenses disent « compte du club pas encore relié », avec le lien vers Réglages › Finances.
- **Saison** (septembre à août, `seasonOf` de l'étape 31) : la section s'appelle « Finances du club · saison 2026-27 ».
- **Quatre tuiles** :
  - Revenus et Dépenses : le compte du club sur la saison, sans virements internes ni comptes hors budget ;
  - Subsides accordés et Sponsors accordés, chacun avec « encaissé », « promis » et le nombre de promesses sans montant.
- **D'où vient l'argent** : les rentrées de la saison par catégorie du compte du club, en barres de la couleur du club.
- **Listes dépliables**, sponsors puis subsides, colonnes alignées (nom, montant, prochaine échéance). Le détail montre :
  - où en est-on (promis ou accordé, encaissé, reste) ;
  - à cheval sur deux saisons ;
  - conditions, depuis (ancienneté en saisons), contrat jusqu'au ;
  - versements (rythme) ;
  - rapport, renouvellement, prochaine démarche, contact, notes ;
  - les **tranches attendues** (reçue, attendue, en retard) ;
  - les **versements rapprochés**.
- **Promis, accordé, encaissé** (migration `202612192140_finances_du_club`) :
  - `stage` (promis ou accordé) ; le montant devient facultatif pour une promesse ;
  - `report_on` et `renewal_on` ;
  - table `project_funding_installments` pour les tranches ;
  - table `project_funding_receipts` pour le rapprochement. Sa clé est la transaction, donc **une rentrée ne compte qu'une fois**, pour un seul financement.
- **Rapprochement** (actions `business.funding.receipt.link` / `unlink`) : seules les rentrées du compte du club pas encore rapprochées sont proposées. Le serveur refuse une rentrée du compte perso, une dépense, un virement interne ou une rentrée déjà rapprochée. Une tranche est « reçue » quand les versements rapprochés couvrent son montant et ceux d'avant (un centime de tolérance).
- **Tranches** : actions `business.funding.installment.add` / `remove`.
- Les quatre actions passent sous validation pour un agent, comme tout le module. Les événements `business.funding_changed` ne portent que l'action et la sorte.
- **Sources en pied** : le compte (et sa dernière lecture), ce qui est noté dans SYLAS, la saison.

**Tests.**

- Unitaires (+6, `club-ledger-32`) :
  - sponsor annuel à cheval sur deux saisons, compté une fois dans chacune ;
  - financement sans date ;
  - ancienneté ;
  - subside en deux tranches (une reçue, une attendue, reste dû, centime de tolérance) ;
  - promesse sans montant ;
  - versement de la saison passée.
- Intégration (+3, `club-finance`) :
  - revenus et dépenses du seul compte du club, par origine ; candidats sans le compte perso ni les dépenses ; projet sans compte ;
  - subside en deux tranches et promesse sans montant ; rapprochement refusé en double, pour un autre financement, depuis le compte perso, pour une dépense ; revenus qui ne doublent pas ; défaire puis refaire ; tranche retirée ; événements sans montant ni nom ;
  - un proche ne lit rien.
- E2E `lot-14b` « plan 32 » :
  - sans compte, puis avec un compte du club et un compte perso fictifs : tuiles, origines ;
  - subside de 6 000 € en deux tranches, rapprochement (le compte perso n'est pas proposé), tranche reçue et tranche attendue, revenus inchangés ;
  - promesse sans montant ;
  - sources ;
  - 390 px, axe.

**Sources manquantes.** Le compte du club n'est relié que si un budget d'Actual est rangé sous la casquette Tigerstorm. Le rapprochement est manuel (pas de proposition automatique par bénéficiaire). Les dépenses ne sont pas ventilées par saison au-delà du total.

**Non vérifié ici.** Le vrai budget du club dans Actual ; Safari et l'iPhone.

## Étape 33 — PRÊT : activité et support

**Existant (vérifié sur `main`, def7d0b).** La fenêtre commune (étape 30) avait déjà le choix 7 jours / 1 mois / 1 an, les indicateurs génériques d'une application avec leur courbe, et « Ce que Prêt me rapporte ». Il manquait les revenus de la société par trimestre, les panneaux propriétaires et demandes d'aide, et l'en-tête propre à une application vendue. La maquette M3 sert de référence.

**Ce qui change.**

- **En-tête** (Prêt seul, `PROJECT_FEATURES.pret.activity`) : teinte menthe de la casquette, initiale et période choisie en vert foncé. La ligne dit le domaine (tiré de l'adresse de l'application), l'état de la **lecture du hub** (« lue par le hub il y a 2 h », « en panne », « pas encore branchée ») et la **dernière version publiée** si le dépôt est suivi.
- **Quatre métriques** :
  - Unités clientes, Propriétaires inscrits, Réservations de lieux : indicateurs de l'application (clés stables du contrat, voir ci-dessous), avec leur écart sur la **période choisie** ;
  - Revenus de l'année (société) : de Finances, du 1er janvier à aujourd'hui, comparés à la **même période de l'année d'avant**. Cette case ne suit pas la période choisie, et le dit.
- **Revenus de la société, par trimestre** (à gauche) : barres empilées Abonnements / Commissions de location / Autres rentrées, total au-dessus. Le total est **exactement la somme des segments**. Un trimestre à venir est en pointillés, « à venir ». Les catégories d'Actual se reconnaissent à leur nom (« Abonnements », « Commissions… ») ; le reste est compté à part, jamais mêlé. Seul le budget d'Actual rangé sous la casquette Prêt compte ; dépenses et virements internes sont écartés. Graphe `role="img"` avec un résumé, légende, et « Voir en tableau ».
- **Propriétaires de lieux** (à droite) : inscrits, avec au moins un lieu publié, lieux publiés, réservations du mois, commission du mois.
- **Demandes d'aide** (à droite) : nombre d'ouvertes, attente de la plus ancienne, délai médian de clôture sur 90 jours ; les cinq plus urgentes, avec priorité et arrivée (application ou mail).
- **À faire et rappels** :
  - une tâche née d'une **échéance récurrente** (domaine, assurance…) est un « Rappel · échéance récurrente », lié à Réglages › Tâches ;
  - une **demande d'aide** dit « Demande d'aide · mail » ou « · Prêt » ; une demande urgente est « Urgent » ;
  - les **pull requests ouvertes** du dépôt suivi (« En revue ») et les **échecs des Actions** de 7 jours (« Échec ») ouvrent GitHub dans un nouvel onglet. **SYLAS ne fusionne rien** : aucun bouton de fusion, la décision se prend sur GitHub.
- **Dépôt GitHub** : un champ « propriétaire/nom » dans la fenêtre (colonne `project_settings.github_repo`, migration `202612192338_pret_activite`, action `business.project.settings` existante). Le connecteur GitHub doit suivre ce dépôt ; sinon la fenêtre le dit.
- **Panne du hub** : bandeau « la dernière lecture a échoué », chiffres de la dernière lecture réussie, lien vers Réglages › Méga hub.

**Données non exposées par le hub** (documentées dans `packages/contrat-sylas/README.md`, sans inventer de route) : type d'une demande (bug, question, idée), état en ligne et dernier déploiement de l'application, factures impayées. Les revenus viennent de Finances, pas de l'application.

**Tests.**

- Unitaires (+10, `app-activity-33`) : sorte de revenu ; total = somme des segments ; trimestre ; écart sur l'année seulement s'il y a de quoi comparer ; demandes (ouvertes, plus ancienne, médiane sur 90 jours, ordre) ; délai lisible et « Urgent » ; domaine ; dépôt `propriétaire/nom` ; assemblage sans aucune source ; revenus suivant l'année.
- Intégration (+6, `app-activity`) : seul le budget de la société (pas le perso, ni dépenses, ni virements), même période de l'année d'avant ; projet sans budget ; demandes ouvertes et fermées depuis 90 jours ; dépôt rien lu puis lu (autre dépôt écarté) ; réglage du dépôt sans toucher à l'étoile, adresse refusée ; tâches nées d'une échéance.
- E2E `lot-14b` « plan 33 » : rien de branché (quatre cases vides qui disent pourquoi) ; Prêt, budget et dépôt fictifs ; en-tête ; métriques ; période qui change les unités et pas les revenus ; somme des segments au tableau ; propriétaires ; demandes ; rappel, demande, pull request et échec liés à leurs sources ; aucun bouton de fusion ; panne du hub ; 390 px ; axe.

**Sources manquantes.** Prêt n'envoie pas encore ces indicateurs ; le budget de la société n'est pas encore rangé sous la casquette Prêt ; le dépôt de Prêt n'est pas encore suivi par le connecteur GitHub.

**Non vérifié ici.** Les vraies données de Prêt ; Safari et l'iPhone.

## Étape 34 — PRÊT : revenus personnels

**Existant (vérifié sur `main`, def7d0b).** Le bloc « Ce que Prêt me rapporte » existait (lot 14B) : droits d'auteur avec une jauge sur un plafond 2026 écrit en dur, dividendes, versements, quatre repères en texte libre (« relevés le 15 décembre ») sans source. Le précompte était obligatoire et proposé d'office (15 %, 30 %). Pas de correction, pas de rapprochement, pas d'exercice précédent, et le net comptait un précompte deviné. La maquette M3 sert de référence pour la présentation, jamais pour les chiffres.

**Couverture champ par champ (maquette M3 → SYLAS).**

| Maquette                                   | Source dans SYLAS                                                               | État                                  |
| ------------------------------------------ | ------------------------------------------------------------------------------- | ------------------------------------- |
| Total annuel brut, en-tête                 | `income_payouts` de l'exercice                                                  | fait, avec retenu et net              |
| Droits d'auteur : montant                  | versements de nature « droits d'auteur »                                        | fait                                  |
| Jauge et « Plafond annuel 2026 »           | repère `royalties.cap` (daté, sourcé), jauge seulement s'il est validé          | fait                                  |
| « Part de tes revenus · max 30 % »         | aucune : SYLAS ne connaît pas la rémunération totale                            | « source manquante », repère 30 % dit |
| Précompte 15 % retenu                      | taux du relevé saisi par versement (jamais deviné)                              | fait, « pas encore connu » possible   |
| Dividendes : précompte ordinaire, VVPR-bis | repères `dividend.withholding`, `dividend.vvprbis` (deux périodes en 2026)      | fait, VVPR-bis signalé « incertain »  |
| « 1re tranche exonérée »                   | repère `dividend.exemption` (source SPF Finances)                               | fait                                  |
| Versements reçus, datés                    | lignes de l'exercice, avec retenu, net, rapprochement                           | fait                                  |
| « 2025 : … · 2024 : … »                    | historique brut / retenu / net par exercice, et un exercice se choisit          | fait                                  |
| Repères à voir avec ton comptable          | repères de l'exercice avec valeur, période, sources, date du relevé, validation | fait                                  |
| « SYLAS met de côté le précompte… »        | rien ne le fait                                                                 | retiré : l'écran ne le promet plus    |

**Ce qui change.**

- **Repères fiscaux datés, sourcés, validés** (`src/domains/business/tax-notes.ts`) : chaque valeur porte son année de revenus, sa période si elle change en cours d'année, le jour du relevé (20/12/2026) et ses sources (nature dite : officielle ou professionnelle). Une valeur n'entre dans un calcul — la jauge, le précompte proposé à la saisie — qu'une fois **validée par Alex** pour cette année et cette **valeur exacte** (`tax_parameter_validations`). Si le repère change dans le code, la validation ne vaut plus. Un régime qui dépend d'une condition qu'SYLAS ignore (attestation du travail des arts, conditions VVPR-bis, part de 30 %) est signalé « incertain ». Aucun taux ni plafond n'est tiré de la maquette.
- **Brut, retenu, net** séparés partout ; un précompte inconnu rend le net « incomplet » au lieu d'un chiffre faux.
- **Exercice précédent** : un choix d'exercice dans l'encadré, sans recharger ; chaque exercice garde ses propres repères (plafond 2025 : 75 360 €) et dit « non relevé » quand il n'y en a pas.
- **Correction** d'un versement (nature, date, brut, précompte), marquée « corrigé ».
- **Rapprochement** avec une rentrée du **compte personnel** (budget d'Actual de la casquette Perso) : jamais le compte de la société, ni une dépense, ni un virement interne ; une rentrée ne sert qu'une fois. L'écart avec le net attendu est dit.
- **Société et versements personnels séparés** : l'encadré le dit, et le rapprochement refuse le compte de la société.

**Actions et routes** : `business.payout.update` (PATCH `/api/business/payouts/[id]`), `business.payout.receipt.link` / `.unlink` (`/api/business/payouts/[id]/rapprochement`), `business.tax_param.validate` (POST `/api/business/reperes-fiscaux`, interdite aux agents : la valeur validée est celle du relevé, jamais celle de la requête). Événements `business.payout_changed` (nouvelles natures) et `business.tax_param_changed`, sans montant.

**Migration** `202612200844_pret_revenus_personnels` : précompte facultatif, `updated_at` des versements, tables `income_payout_receipts` et `tax_parameter_validations`.

**Tests.**

- Unitaires (+9, `personal-income-34`) : net inconnu sans fausser le brut, exercice précédent, écart de rapprochement, précompte vide ≠ zéro, chaque repère daté et sourcé, période du VVPR-bis, validation liée à la valeur exacte, assemblage avant et après validation.
- Intégration (+4, `personal-income`) : correction et événements sans montant ; rapprochement seulement depuis le compte perso, une fois, défait, retiré avec le versement ; sans budget perso ; validation qui ignore une valeur de la requête.
- E2E `lot-14b` « plan 34 » : plafond à valider puis jauge ; régime incertain ; exercice précédent ; correction ; rapprochement (le compte de la société n'est jamais proposé) et écart ; accès refusé sans session (401) et depuis une autre origine (403) ; 390 px ; axe. Le test « un versement et ses repères » saisit maintenant le précompte.

**Sources manquantes.** Rémunération totale (part de 30 %) ; repères 2025 du précompte ; conditions VVPR-bis des parts ; aucun budget d'Actual n'est encore rangé sous Perso pour le rapprochement. Les sources des plafonds sont professionnelles (Securex, Accountable, Baker Tilly) : le tableau officiel du SPF pour l'exercice 2027 n'a pas été trouvé.

## Étape 35 — Contacts : fusion avec accord

**Existant (vérifié sur `main`, 00aef47).** La création d'une personne (locale ou iCloud) et la synchronisation aller-retour avec ETag existaient depuis le lot 03, testées contre un faux serveur et un vrai Radicale. Il n'y avait ni détection de doublons, ni fusion, ni historique de la fiche ; les cercles se lisaient dans les étiquettes sans se régler sur la fiche.

**Ce qui change.**

- **Doublons possibles** (`/contacts/doublons`, lien depuis Contacts avec leur nombre) : chaque paire porte ses **indices** — même adresse (normalisée : casse, `+étiquette`, points et `googlemail` de Gmail), même numéro (format international, +32 par défaut, `(0)` et `00` compris), noms proches (pourcentage), même anniversaire ou anniversaire différent — et une force : « Probable » ou « À vérifier ». Un anniversaire différent fait passer « À vérifier ».
- **Deux personnes, un numéro** : deux noms éloignés sur un même numéro donnent « Numéro partagé : peut-être deux personnes d'un même foyer », jamais « Probable ».
- **Comparatif champ par champ** : source (iCloud ou SYLAS seul), noms, organisation, fonction, anniversaire, notes, adresses, numéros, étiquettes ; « identique », « d'un seul côté : gardé » ou « différent ». Le tableau défile seul sur téléphone.
- **Trois choix** : **Fusionner** (fiche à garder, puis un choix par champ en désaccord ; les notes peuvent se garder l'une sous l'autre ; adresses, numéros et étiquettes s'additionnent), **Ignorer** (la paire ne revient plus), **Reporter de 30 jours**.
- **Accord** : la fusion demande une confirmation. **Supprimer la carte en double d'iCloud** est une case à part, décochée, montrée seulement si cette fiche vient d'iCloud. Sans elle, la carte reste dans iCloud et SYLAS ne la recrée jamais en fiche.
- **Ce qui est préservé** : la fiche gardée reçoit échanges, relations, tâches et autres liens (copiés), prêts, financements, attentes Slack, messages partagés ; la fiche fondue est archivée avec sa vCard et ses notes, et son identifiant reste désigné par `merged_into`. Une fiche utilisée par Santé ne peut pas être fondue dans une autre.
- **Reprise, conflits, annulation** : une fusion se fait en une transaction (une coupure ne laisse rien à moitié) et se relance sans effet. Une suppression refusée par ETag suit la règle d'iCloud qui gagne, avec notification ; la fusion tient. « Annuler la fusion » remet chaque ligne à sa place, rend à la fiche gardée son état d'avant et rouvre l'autre — en recréant sa carte si elle avait été supprimée d'iCloud. Refusé si la fiche gardée a changé depuis.
- **Fiche d'une personne** : « Cercles et projets » (cases Couple, Famille, Amis, qui rangent ses rendez-vous dans le calendrier du cercle ; projets reliés par une tâche, un rendez-vous ou un financement), « Historique de la fiche » (fusions avec leur annulation, événements sans contenu).
- **Couple, Famille, Amis, Foyer, Vacances** restent des catégories de calendrier : aucune carte projet n'est créée.

**Migration** `202612201029_contacts_fusion` : colonne `crm_people.merged_into`, tables `crm_duplicate_decisions` et `crm_merges`. Rien n'est supprimé.

**Tests.**

- Unitaires (+10, `contacts-dedupe-35`) : adresses, numéros, noms proches ; indices et force ; numéro partagé ; anniversaire ; champs en désaccord ; fusion des champs (choix, listes, notes l'une sous l'autre).
- Intégration (+11, `contacts-merge`) : création manuelle et aller-retour ; indices et numéro partagé ; ignorer, reporter, remettre ; fusion sans suppression distante (carte gardée, jamais recréée, relance sans effet, historique) ; annulation ; fusion avec suppression puis annulation qui recrée ; conflit ETag ; coupure (tout ou rien) ; module protégé ; annulation refusée après modification ; garde de schéma (toute clé vers une personne est traitée).
- Radicale (+1, `carddav`) : fusion avec accord, suppression réelle de la carte en double, puis annulation qui la recrée.
- E2E `lot-03` « plan 35 » : indices, numéro partagé ignoré, comparatif, choix par champ, pas de case iCloud pour des fiches locales, fusion, tâche suivie, historique, cercle coché puis décoché, annulation, 390 px, axe.

**Non vérifié ici.** Un vrai carnet iCloud (seuls le faux serveur et Radicale ont servi) ; Safari et l'iPhone.

## Étape 36 — Santé : contacts d'urgence

**Existant (vérifié sur la branche de l'étape 35, 85bcb33).** La fiche de base de la Santé (`health/dossier-forms.tsx`, `domains/health/dossier.ts`) gardait les contacts d'urgence dans un seul champ de texte libre (`emergencyContacts`, 1 000 caractères, dans le JSON chiffré de la fiche). Aucun lien avec Contacts, aucun ordre, aucun numéro préféré. La zone santé se verrouille déjà après 30 minutes (page et actions `recentAuth`).

**Ce qui change.**

- **Plusieurs fiches de Contacts, ordonnées** (`/sante`, bloc « Contacts d'urgence ») : rang d'appel, **numéro préféré** parmi ceux de la fiche (ou « le premier de sa fiche »), **lien facultatif** (partenaire, parent, enfant, frère ou sœur, autre famille, ami·e, voisin·e, collègue, autre). Monter, descendre, modifier, retirer. Lien `tel:` au format international. La « Fiche » de la Santé liste les contacts dans l'ordre.
- **Texte libre conservé** (« Contacts d'urgence (texte libre) ») et **association manuelle** : SYLAS propose les fiches que le texte semble nommer (un numéro du texte présent sur une fiche, ou prénom et nom présents tous deux), avec « Associer ». Rien n'est relié tout seul ; le texte reste tant qu'Alex ne l'efface pas.
- **Modification dans Contacts** : le nom suit la fiche. Un numéro choisi qui a quitté la fiche est signalé, et le premier de la fiche est proposé à la place. Une fiche sans plus aucun numéro montre le numéro noté au dernier enregistrement. Sans numéro nulle part, « Aucun numéro : ajoute-en un sur sa fiche ».
- **Fusion dans Contacts** (étape 35) : le contact suit la fiche gardée (« Fiche fusionnée dans Contacts avec … »). Deux contacts devenus la même personne sont signalés (« Même personne que le contact n° 2 : tu peux retirer celui-ci »). Une annulation de fusion ramène le contact à sa fiche d'origine, sauf s'il a été enregistré entre-temps.
- **Suppression dans Contacts** : le contact reste, avec le nom et le numéro notés, marqué « n'est plus dans tes contacts » ; il se rattache à une autre fiche depuis « Modifier ».
- **Refus** : fiche inconnue, retirée ou fondue ; personne déjà présente ; numéro absent de la fiche ; plus de dix contacts ; ordre envoyé d'après une liste périmée.
- **Relation protégée côté Santé** : identifiant de la fiche, nom, numéros et lien dans un JSON chiffré propre à la ligne, **sans clé étrangère** vers le CRM (une clé en clair dirait qui sont les contacts d'urgence). Aucun lien entre éléments, aucun événement portant la fiche : la fiche du contact, son historique (étape 35), les notifications et les journaux n'en disent rien. L'événement dit `health.record_changed` / `emergency_contacts` ; l'audit d'un retrait ne porte que l'identifiant de la ligne.
- **Verrouillage** : actions `health.emergency_contact.add|update|reorder|delete` en `recentAuth`, fermées aux agents ; sans reconfirmation, l'écran ne montre rien et l'écriture répond 403 `RECENT_AUTH_REQUIRED`.

**Migration** `202612201120_sante_contacts_urgence` : une table `health_emergency_contacts` (rang, JSON chiffré). La fiche de base et son texte libre ne sont pas touchés.

**Tests.**

- Unitaires (+9, `sante-urgence-36`) : même numéro écrit autrement ; numéro choisi, premier, remplacé, gardé, aucun ; lien `tel:` ; propositions par numéro et par nom, prénom seul refusé, fiche déjà reliée écartée.
- Intégration (+8, `sante-urgence`) : migration sur une base d'avant avec texte libre (fiche identique octet pour octet) ; ordre, numéro préféré, lien, rien en clair (table, événements, audit) ; refus ; changements de la fiche ; fusion, doublon signalé, annulation ; suppression puis rattachement ; ordre et renumérotation ; rien côté CRM (liens, historique, notifications) et actions verrouillées.
- E2E `lot-03` « plan 36 » : écran verrouillé et écriture refusée (403) ; reconfirmation ; texte libre gardé et association proposée ; ajout avec numéro fixe et lien ; ordre ; modification ; fiche du CRM sans trace ; retrait ; 390 px ; axe ; refus à nouveau après expiration.

**Non vérifié ici.** Un vrai carnet iCloud ; l'appel depuis l'iPhone (lien `tel:`) ; Safari.

## Étape 37 — Mutuelle : lire et vérifier un contrat

**Existant (vérifié sur `main`, 71ab2d7).** Documents rangeait un contrat au coffre chiffré et pouvait le faire lire par Claude (ADR 0052), mais jamais un document de santé, jamais un scan, et sans lien entre une valeur lue et sa page. Aucune fiche de couverture, aucune notion d'avenant ni de doublon. Le texte d'un PDF s'extrayait d'un bloc (`pdfText`), sans les pages.

**Ce qui change.**

- **Lecture sur place** ([ADR 0055](decisions/0055-couvertures-lues-sur-place.md)) : sur un PDF du coffre, « Lire le contrat sur place » extrait le texte page par page (`pdfPages`, `unpdf`, sans réseau) et le lit avec des règles : libellés (« Organisme : », « Date d'effet : »…), sections (Garanties, Exclusions, Justificatifs, Procédure, Délais) et tout délai écrit ailleurs (« dans les 30 jours », « stage d'attente »). Aucun fournisseur d'IA, quelle que soit la catégorie.
- **Fiche privée de couverture** (`/documents/[id]/couverture`, zone protégée) : organisme, numéro, période, garanties, exclusions, justificatifs, procédure, délais. Chaque valeur proposée renvoie à **sa page et sa ligne** ; « p. 2 » ouvre le texte de la page, lignes reprises surlignées (`/couverture/page/[n]`), et « ouvrir le PDF à cette page » ouvre le fichier à la bonne page.
- **États** : proposé (lu, pas encore relu), vérifié (« C'est bien ça »), saisi (corrigé ou entré par Alex), **à vérifier** quand c'est absent, contradictoire (les valeurs lues sont montrées, chacune avec sa page, à garder d'un geste) ou illisible. L'en-tête ne dit jamais « vérifié » pour une valeur seulement proposée.
- **Une relecture** ne défait rien de ce qu'Alex a vérifié ou saisi ; une ligne gardée telle quelle à la correction garde sa source.
- **Saisie à la main** quand la lecture est interdite : papier d'identité, document resté dans Paperless (pas rapatrié), photo (pas de reconnaissance de texte locale). Un scan sans texte donne une fiche « illisible », tout à vérifier.
- **Avenant** : reconnu en tête de document, rattaché d'un geste au contrat de même numéro ; « Avec les avenants » montre les garanties et exclusions du contrat, celles de l'avenant remplaçant celles qui portent le même nom. Le contrat lui-même n'est pas réécrit.
- **Doublon** : le même fichier (empreinte chiffrée) ou le même contrat à la même date d'effet est signalé des deux côtés ; rien n'est supprimé seul.
- **Aucune échéance sur une supposition** : la lecture ne crée ni tâche, ni proposition, ni date d'expiration. La fin de couverture ne devient l'échéance du document (avec son rappel existant) qu'une fois vérifiée ou saisie.
- **Liste** `/documents/couvertures`, et un bloc « Couverture » sur la fiche du document.
- **Droits** : actions `documents.coverage.*` (lire, à la main, corriger, vérifier, rattacher, nature, échéance, supprimer), connexion récente, fermées aux agents. Fiche chiffrée (`document:<id>:coverage`) ; événement `document.coverage_changed` (verbe et nombre) ; audit `documents.coverage_analyzed` (catégorie, pages) et `documents.coverage_deleted` ; ouvrir une page est noté comme une ouverture du fichier.

**Migration** `202612201237_couvertures` : une table `document_coverages`. Rien de modifié.

**Tests.**

- Unitaires (+11, `couverture-37`, sur des PDF fictifs écrits par `tests/support/fictive-pdf.ts`) : dates en chiffres et en lettres ; illisible ; contrat fictif lu avec pages et extraits ; absent, contradictoire, date illisible ; délai hors section ; scan ; page scannée au milieu ; avenant et garantie remplacée ; doublon ; relecture qui garde le vérifié ; état de la fiche.
- Intégration (+9, `couvertures`) : rien ne part (aucun appel d'IA), aucune tâche ni échéance, rien en clair ; vérifier, corriger, relire, poser l'échéance ; contradiction tranchée avec sa page ; scan ; photo refusée puis saisie ; politique ; avenant rattaché, garantie remplacée, document effacé ; doublon des deux côtés ; droits (connexion récente, agents refusés).
- E2E `lot-03` « plan 37 » : lecture depuis le document, valeurs et sources, page relue et surlignée, échéance après vérification seulement, scan saisi à la main, avenant rattaché, doublon signalé, 390 px, axe, zone verrouillée (page, texte de page et lecture refusés).

**Non vérifié ici.** Un vrai contrat de mutuelle (mise en page réelle) ; l'ouverture du PDF à la bonne page dans Safari et sur l'iPhone.

## Étape 38 — Assurance employeur et remboursements

**Existant (vérifié sur la branche de l'étape 37, ffb6614).** La fiche de couverture du plan 37 lisait un contrat de mutuelle ou d'assurance ; rien ne regardait un contrat de travail au dépôt, aucune notion de couverture « à confirmer », d'annexe, ni de demande de remboursement. Les tâches et leurs rappels existaient (module Tâches).

**Ce qui change.**

- **Au dépôt** d'un PDF au coffre (route du coffre, « Déposer », pièce jointe rangée : tous passent par `storeInVault`), SYLAS regarde sur place, sans IA, si c'est un **contrat de travail** qui mentionne une **assurance collective** (assurance groupe, hospitalisation collective, soins de santé…) et quelles **annexes** il cite (« annexe 3 », « règlement de l'assurance groupe »). Il ne note qu'une proposition chiffrée, avec la page et la ligne. Rien d'autre : ni fiche, ni tâche, ni date. Jamais pour un document rangé en Identité ou Santé.
- **Sur la fiche du document** : la mention, l'annexe citée avec « Ajouter la demande à mes tâches » (une tâche, sur demande ; rien n'est envoyé), puis « Proposer une couverture à confirmer » ou « Ce n'est pas une assurance ».
- **Couverture à confirmer** : née vide de garanties. **Elle ne s'active jamais sur la seule mention de l'employeur** : il faut relier l'annexe (déposée et lue comme au plan 37) et en vérifier les garanties, ou saisir les garanties soi-même. Avec l'annexe reliée, la page montre ce que couvre l'annexe (lignes vérifiées seulement).
- **Changement de contrat** : activer la couverture d'un nouveau contrat de travail alors qu'une autre est active demande de confirmer qu'elle la remplace ; l'ancienne devient « terminée », ses demandes en cours restent suivies, aucune nouvelle demande ne s'y ouvre.
- **Demandes de remboursement** (couverture active) : le fait (libellé neutre : hospitalisation, consultation…), sa date, la **garantie vérifiée** concernée, le **délai vérifié** à respecter. Justificatifs repris des lignes vérifiées, à cocher. Suivi **à préparer → envoyé → complément demandé → remboursé / refusé** ; on ne passe pas à « remboursé » sans « envoyé ». Chaque état est ce qu'Alex déclare : **aucune transmission automatique**.
- **Rappels calculés** : limite = date du fait + délai de la clause vérifiée (« dans les 30 jours », « 2 mois après » ; une carence n'est pas un délai). Rappel une semaine avant (jamais dans le passé ni après la limite), en tâche **au titre neutre** (« Demande de remboursement à envoyer »), sans note : l'agenda, les tâches et Aujourd'hui ne montrent rien de médical. Un complément demandé avec une date donne son propre rappel. **Échéance inconnue** (aucune clause vérifiée, ou clause sans durée) : aucune date, aucun rappel, et l'écran le dit. **Rappel annulé** : la tâche se ferme, aucun changement d'état ne la recrée tant qu'Alex ne le rétablit pas.
- **Doublons** : le même contrat déposé deux fois n'est pas reproposé (empreinte du fichier) ; une demande pour la même garantie à la même date est refusée.
- **Droits** : actions `documents.coverage.hint.accept|hint.dismiss|annex_task|annex|activate` et `documents.claim.create|status|proof|reminder|delete`, connexion récente, fermées aux agents. Demandes chiffrées (`coverage-claim:<id>:data`), propositions chiffrées (`document:<id>:coverage-hint`) ; événements `document.coverage_hint` et `document.claim_changed` sans contenu ; audit `documents.coverage_activated`, `documents.claim_deleted`.

**Migration** `202612201344_assurance_employeur` : trois colonnes sur `document_coverages` (origine, activation, annexe ; les fiches existantes restent actives), tables `coverage_hints` et `coverage_claims`.

**Tests.**

- Unitaires (+8, `assurance-employeur-38`) : mention et annexe relevées avec leur page ; rien sans contrat de travail ou sans assurance ; durées des clauses, carence écartée ; limite (fin de mois comprise) ; rappel ; passages d'état ; titres neutres.
- Intégration (+12, `assurance-employeur`) : relevé au dépôt sans rien créer d'autre ; doublon de dépôt ; document en santé non regardé ; activation refusée sur la mention seule, puis sur l'annexe non vérifiée, acceptée une fois vérifiée ; tâche d'annexe sur demande ; demande avec rappel neutre, rien en clair, rien d'envoyé, états et complément ; échéance inconnue ; clause ou garantie non vérifiée refusée ; doublon de demande ; rappel annulé qui ne revient pas, rétabli ; changement de contrat ; droits.
- E2E `lot-03` « plan 38 » : dépôt par la route du coffre, proposition et page, tâche d'annexe, activation refusée puis acceptée après vérification de l'annexe, demande et rappel neutre, tâches à venir sans rien de médical, rappel annulé, « J'ai envoyé » sans envoi, doublon de dépôt, 390 px, axe, refus hors zone protégée. Le test « plan 35 » vise désormais « annulée » exactement (il pouvait trouver aussi « fusion annulée »).

**Non vérifié ici.** Un vrai contrat de travail et une vraie annexe d'assurance groupe ; l'affichage dans l'agenda de l'iPhone.

## Étape 39 — Sport : aperçu et matériel

**Existant (vérifié sur `main`, 2fb91fb ; rebasé sur d8039b4).** Sport avait sept onglets techniques (tableau, Séances, Plan, Progrès, Treks, Matériel, Strava) et pas de vue par discipline. Le tableau montrait la séance du jour, la semaine et les objectifs, sans période ni comparaison, et sans distinguer le prévu du réalisé. Garmin Connect et l'iPhone écrivent chacun la même activité dans Apple Santé, sous deux identifiants : SYLAS la comptait deux fois. Le matériel n'avait aucun lien avec l'inventaire, et le matériel retiré disparaissait de l'écran.

**Ce qui change.**

- **Onglets** : Aperçu, Salle, Course, Trek, Autres, Matériel. Séances, Plan et Progrès restent des pages, atteintes depuis les sections ; les adresses ne changent pas.
- **Aperçu sur 7, 28 ou 90 jours** (`?periode=`), en tête de Sport et de chaque section : volume (temps, séances), fréquence par semaine et jours actifs, distance, dénivelé, régularité (semaines actives), progression contre la période d'avant de même longueur. Une mesure qu'aucune séance n'a donne « non mesurée », jamais zéro ; une séance sans durée est signalée. Pas de progression sans période d'avant.
- **Prévu et réalisé** : les jours d'entraînement réglés dans Plan contre les jours faits — prévus, faits, manqués, hors plan, à confirmer (arrivée à la salle). Sans jours réglés, l'écran le dit et renvoie à Plan.
- **Salle** (musculation, calisthenics, HIIT, cardio, yoga, et toute séance de la salle) : aperçu avec prévu et réalisé, rotation et prochaine séance, compétences. **Course** : sorties et objectifs de course. **Trek** : la page des treks, inchangée. **Autres** : par sport.
- **Forme et objectifs** : le niveau de la forme du jour (jamais une mesure) et les objectifs restent sur l'aperçu ; sans mesure reçue, il le dit.
- **La même activité, deux sources** : à la réception, une séance du même sport (ou « autre »), commencée à 10 minutes près, de durée proche, est reconnue comme la même. Elle reste **une** séance ; le second identifiant est gardé (`health_alias_ids`) pour qu'un nouvel envoi ne la recrée pas, et ses mesures ne comblent que les vides. Une source ne réécrit plus l'autre à chaque synchronisation. Le reçu dit « N en double (comptée(s) une fois) ».
- **Matériel et inventaire** : un vélo ou des chaussures se relient à un objet de l'inventaire par son identifiant ; rien n'est recopié. Un objet n'a qu'un matériel actif. La fiche de l'objet montre les kilomètres lus dans Sport. Un objet retiré de l'inventaire garde le lien (marqué « retiré ») ; on ne relie pas un objet retiré.
- **Matériel retiré** : listé à part, avec ses kilomètres, ses séances et l'objet relié ; ses entretiens restent en base.
- **Santé verrouillée** : l'aperçu ne lit aucune mesure chiffrée, donc Sport s'ouvre sans reconfirmation et Santé reste fermée.
- **Droits** : action `sport.equipment.link` (agents : validation), route `PUT /api/sport/materiel/[id]/inventaire`, audit `sport.equipment_saved` (`inventoryLinked`). Événement `sport.workout_changed` (`duplicate_source`) quand une copie complète une séance.

**Migration** `202612201442_sport_apercu_materiel` : deux colonnes ajoutées (`workouts.health_alias_ids`, `sport_equipment.inventory_item_id`, `ON DELETE SET NULL`) et deux index. Rien de supprimé ni de réécrit.

**Tests.**

- Unitaires (+7, `sport-apercu-39`) : sections, périodes, statistiques avec mesures absentes, prévu et réalisé, progression, même activité (sport, 10 minutes, durées).
- Intégration (+6, `sport-apercu`) : Garmin Connect + iPhone → une séance complétée sans écraser, renvois sans effet, comptée une fois ; deux sports au même moment restent deux ; données absentes ; matériel relié sans copie, unique par objet, objet retiré, matériel retiré qui garde kilomètres et entretien ; droit de l'action ; aperçu sans mesure de santé. Les tests existants vérifient le nouveau compteur `duplicates`.
- E2E `lot-05` « plan 39 » : envoi en double, onglets, périodes 7/28/90, prévu et réalisé, Autres, Salle, Course, liaison à l'inventaire et fiche de l'objet, matériel retiré, 390 px, axe, Santé verrouillée. `socle` suit les nouveaux onglets.

**Non vérifié ici.** Un vrai envoi de Health Auto Export avec Garmin Connect et l'iPhone (le seuil de 10 minutes et le rapport de durées sont à confirmer sur les données d'Alex) ; le rendu sur l'iPhone.

## Étape 40 — Salle : bibliothèque et modèles

**Existant (vérifié sur `main`, d8039b4).** Une séance type de la rotation n'avait qu'un nom, un texte libre (« Développé couché 4×8 ») et une version allégée en texte. Créer, monter, descendre et retirer existaient ; dupliquer non. Aucun exercice, muscle, charge ni repos structuré. Une séance faite pointait vers sa séance type et en affichait le nom **actuel** : renommer le modèle réécrivait l'historique.

**Ce qui change.**

- **Bibliothèque d'exercices** (Sport › Plan) : nom, variante (« prise serrée »), équipement (poids du corps, barre, haltères, kettlebell, machine, poulie, élastique, barre de traction, anneaux, autre), muscles principaux (au moins un) et secondaires (jamais les deux à la fois), consignes. Un même nom et une même variante ne s'ajoutent pas deux fois. Un exercice encore dans une séance type ne quitte pas la bibliothèque (l'écran dit laquelle).
- **Séance type détaillée** : des exercices de la bibliothèque, dans l'ordre (monter, descendre, enlever), avec séries, cible en répétitions, secondes ou mètres (de… à…), charge en kg ou en lb (« 62,5 » à la virgule), repos et consignes. Pour un exercice au poids du corps, la charge est un **lest** (vide : sans lest). Le texte libre et la version allégée restent.
- **Dupliquer** une séance type : la copie, exercices compris, arrive en fin de rotation ; elle se modifie sans toucher l'original. Créer, réordonner et retirer sont inchangés ; la rotation (ordre, prochaine séance) aussi.
- **Modèle et séance faite** : quand une séance devient faite avec une séance type (saisie, arrivée confirmée, montre reçue par Apple Santé, rattachement), SYLAS fige un **instantané** du modèle : nom, version allégée ou non, texte, exercices. Modifier, dupliquer, renommer ou retirer le modèle, ou renommer un exercice, ne change plus aucune séance faite. La fiche d'une séance montre « Séance prévue ce jour-là » et dit si le modèle a changé depuis. Rattacher une séance à une séance type reprend le modèle actuel ; la détacher efface l'instantané. Une arrivée pas encore confirmée suit le modèle vivant.
- **Les séances déjà faites** reçoivent, à la migration, le modèle tel qu'il est (son texte) : il ne bougera plus.
- **Reprise sur le téléphone** : ce qui est saisi dans les exercices d'une séance type et pas encore enregistré est gardé sur l'appareil. Après un rechargement ou un écran verrouillé, le bloc se rouvre avec « Brouillon repris sur cet appareil » et la saisie telle quelle ; « Revenir à la version enregistrée » l'abandonne.
- **Fiche du jour** (cockpit) : la séance du jour liste ses exercices détaillés (« Développé couché — 4 × 8–10 · 62,5 kg · repos 2 min ») ; sans détail, le texte libre comme avant.
- **Droits** : `sport.routine.duplicate`, `sport.routine.exercises`, `sport.exercise.create`, `sport.exercise.update` (une IA les fait seule, comme le reste du plan), `sport.exercise.archive` (validation d'Alex). Événement `sport.plan_changed` (quoi, verbe ; jamais un nom ni une charge), aussi émis désormais par la création, la modification et le retrait d'une séance type. Audit `sport.routine_duplicated`, `sport.routine_exercises_saved`, `sport.exercise_*`.

**Migration** `202612201545_salle_modeles` : deux tables (`sport_exercises`, `sport_routine_exercises`), une colonne `workouts.routine_snapshot`, remplie pour les séances faites qui ont une séance type. Rien de supprimé.

**Tests.**

- Unitaires (+7, `salle-modeles-40`) : écriture d'une ligne (plage, charge absente, lb, secondes, mètres, poids du corps et lest, repos), texte d'une séance type, saisie à la virgule, règles (muscle principal requis, pas principal et secondaire, cible haute ≥ basse, unités connues).
- Intégration (+9, `salle-modeles`) : bibliothèque et doublons ; séance type détaillée (kg, lb, secondes, lest) ; exercice utilisé non retirable, exercice retiré refusé, refus sans effet ; copie indépendante ; modification ultérieure du modèle et renommage d'un exercice sans effet sur la séance faite (titre, nom, instantané) ; ressenti sans effet, version allégée notée ; rattacher et détacher ; arrivée figée à la confirmation ; séance type retirée, rotation conservée ; droits des agents et événements sans contenu.
- E2E `lot-05` « plan 40 » : bibliothèque, séance A à 62,5 kg, copie puis retrait, fiche de la séance A du matin qui garde son ancien modèle, à 390 px séance B lestée de 10 lb interrompue par un rechargement puis reprise et enregistrée, axe.

**Non vérifié ici.** Safari sur l'iPhone (stockage de l'appareil en navigation privée : la reprise n'y marche pas, l'enregistrement si) ; saisie des séries réellement faites (étape 41).

## Étape 41 — Salle : performances et muscles

**Existant (vérifié sur la branche de l'étape 40, 8799824, après l'étape 39).** Une séance de salle n'avait que sa durée, son ressenti et (étape 40) l'instantané de sa séance type. Aucune série réelle, aucune performance par exercice, aucun record de salle (les records existants portent sur la distance, la durée, l'allure et le dénivelé). Les exercices avaient leurs muscles (étape 40), sans aucun affichage. La rotation disait quelle séance faire, sans dire pourquoi ni ce qui avait déjà servi.

**Ce qui change.**

- **Séries réelles** sur la fiche d'une séance (faite, ou arrivée pas encore confirmée) : pour chaque exercice prévu par l'instantané (ou le modèle vivant pour une arrivée), et pour tout exercice ajouté pendant la séance, chaque série avec ce qui a été fait (répétitions, secondes ou mètres) et la charge en kg ou lb (lest pour un exercice au poids du corps). La charge proposée vient de la dernière série, sinon de la dernière fois, sinon du modèle.
- **La dernière fois** (séance précédente de cet exercice) et les **records**, par exercice et par variante (une variante est un exercice à part de la bibliothèque) :
  - **charge maximale**, comparée en kilos (135 lb s'affichent « 135 lb (61,2 kg) ») ;
  - **répétitions à charge égale** : à chaque charge, le plus de répétitions (135 lb et 61,23 kg sont la même barre) ;
  - **meilleur volume** d'une séance, par unité : kilos soulevés (répétitions × charge), répétitions sans charge, secondes, mètres. On n'additionne jamais deux unités.
- **Corriger** une série, la **ne pas compter** (aidée, mal comptée : elle reste visible, barrée) ou la **retirer** (les numéros restent continus). Rien n'est gardé à part : tout se recalcule à la lecture, donc une correction se voit partout tout de suite.
- **Données insuffisantes** : sans série valide, l'écran le dit ; la première séance d'un exercice n'a pas de « dernière fois » ; un exercice sans charge n'a pas de charge maximale (« sans lest jusqu'ici »).
- **Silhouette face et dos**, dessinée pour SYLAS (SVG) : muscles principaux pleins, secondaires hachurés (pas la couleur seule), et l'équivalent texte dessous, qui est aussi le nom de l'image. Sur la fiche d'une séance (d'après les séries notées, sinon d'après ce qui était prévu, et l'écran dit lequel) et sur la séance suggérée.
- **Séance suggérée expliquée** (Sport, bloc Aujourd'hui) : « Prévue aujourd'hui : B — Tirage, la suivante après A — Poussée (faite hier) », et, si ses muscles principaux ont servi ces deux derniers jours (séries notées, sinon séance prévue), « Déjà travaillé récemment : Dos (hier, A — Poussée) ». Un rappel, pas un avis médical ; la rotation ne change pas.
- **Droits** : `sport.set.add`, `sport.set.update`, `sport.set.remove` sont **interdits aux agents** (noter une série, c'est déclarer ce qu'Alex a fait, comme ajouter une séance). Événement `sport.workout_changed` avec `fields: ["sets"]`, sans contenu.

**Migration** `202612201703_salle_series` : une table `sport_sets`. Rien de modifié. À fusionner après #165 (étape 40), dont elle part.

**Tests.**

- Unitaires (+10, `salle-performances-41`) : volume par unité (livres converties, invalidées exclues), données insuffisantes, dernière fois et charge maximale, répétitions à charge égale entre kg et lb, correction et invalidation, exercice sans charge, écriture d'une série, muscles des deux derniers jours, explication de la séance suggérée.
- Intégration (+7, `salle-performances`) : sans série, la séance montre le prévu ; séries notées (hors programme, sans charge, lest en lb) ; séance suivante avec dernière fois, records et variante à part ; correction, invalidation, retrait et numérotation ; arrivée acceptée, séance écartée et exercice inconnu refusés ; séance suggérée expliquée et groupe récent signalé, puis plus rien au-delà de deux jours ; droits des agents et événements.
- E2E `lot-05` « plan 41 » : séance A d'hier, prévu affiché, données insuffisantes, trois séries, série aidée qui ne compte plus et charge maximale qui redescend, correction et record à charge égale, tractions ajoutées sans charge, silhouette et son texte, 1440 et 390 px, axe.

**Non vérifié ici.** Saisie entre deux séries sur l'iPhone, en salle. La séance suggérée n'est pas vue dans l'e2e : le jour de l'essai, la séance du jour est déjà faite (l'intégration la couvre).

## Étape 42 — Course et planification dans l'agenda

**Existant (vérifié sur `main`, f53614c).** Aucun modèle de sortie de course. Une séance n'existait qu'une fois faite (ou arrivée à la salle) : rien ne la prévoyait dans l'agenda. Le lien « Planifiée dans » / « Créneau de » (`planned_in`) reliait seulement une tâche à son créneau. Une séance de l'agenda (habitude, casquette Sport) n'avait aucun lien vers Sport.

**Ce qui change.**

- **Modèles de sortie** (Sport › Course) : footing, fractionné, tempo, sortie longue, faits de blocs — échauffement, corps de séance, retour au calme —, chacun en durée ou en distance, avec son allure, ses répétitions et sa récupération entre deux répétitions. Les quatre modèles de départ se créent d'un geste (« Fractionné » : 15 min, 6 × 400 m récup 1 min 30, 10 min) puis s'ajustent ; rien n'est semé en base. Totaux par unité (« 32 min 30 + 2,4 km »), jamais convertis l'un dans l'autre.
- **Planifier une séance** (`/sport/planifier`) : choisir Salle, Course, Trek ou Autres, puis **+** ouvre la bibliothèque de cette section (séances types, modèles de sortie, ou séance libre et son sport). Jour, heure, durée (proposée d'après le modèle), calendrier, et **répétition** chaque semaine (2 à 12 fois : une séance et un rendez-vous par date, en série).
- **Depuis une séance** : « Planifier dans l'agenda » sur chaque séance type (Plan), chaque modèle de sortie (Course) et « Planifier de nouveau » sur une séance faite.
- **Le même lien dans les deux sens** : la séance prévue (état `planned`) est reliée à son rendez-vous par `planned_in`, comme une tâche. La fiche de la séance mène au rendez-vous, la fiche du rendez-vous (bloc « Séance ») à la séance ; le lien reste quand la séance est faite.
- **Rien de privé vers Apple** : le rendez-vous s'appelle « Salle », « Course — fractionné », « Trek » ou « Sport », sans note. Ni nom de séance type, ni exercice, ni charge, ni bloc ne part vers iCloud.
- **Déplacement** : l'heure attendue est celle du rendez-vous ; le déplacer (dans SYLAS ou Apple Calendar) déplace la séance attendue. **Annulation** : supprimer le rendez-vous annule la séance ; « Annuler cette séance » ou « Annuler celle-ci et la suite » (série) supprime aussi le rendez-vous.
- **Rapprochement sans double compte** : une séance d'Apple Santé qui commence à trois heures près d'un rendez-vous vivant, de section compatible (salle pour la salle, course pour la course, même sport pour le reste), **devient** la séance prévue (compteur `merged` du reçu) ; un renvoi ne recrée rien. Une arrivée à la salle reprend la séance de salle prévue. Sans montre, « C'est fait » (dès une heure avant le rendez-vous). Une séance prévue ne compte nulle part (statistiques, habitudes, matériel, journal : séances faites seulement).
- **Instantané** : une sortie faite garde le modèle de ce jour-là (`run_snapshot`), comme la séance type (étape 40).
- **Sport** : bloc « Séances prévues » (deux semaines) avec lien « Planifier ».
- **Droits** : `sport.run_template.create/preset/update` (une IA les prépare seule), `.archive` (validation) ; `sport.session.plan` et `sport.session.cancel` (validation : un rendez-vous part vers Apple, comme `calendar.event.create`) ; `sport.session.complete` interdit aux agents. Événement `sport.plan_changed` (`run_template`, `session`, sans contenu) ; audit `sport.run_template_*`, `sport.session_planned`, `sport.session_cancelled`.

**Migration** `202612201835_course_planification` : table `sport_run_templates` ; `workouts` : état `planned`, colonnes `run_template_id`, `run_snapshot`, `plan_series_id`, index des séances prévues. Rien de supprimé.

**Tests.**

- Unitaires (+6, `course-planification-42`) : durées et distances, quatre modèles de départ, totaux par unité, créneau estimé, récupération seulement entre répétitions, titre envoyé à Apple, section d'une séance prévue.
- Intégration (+9, `course-agenda`, faux serveur iCloud) : modèles de départ ajustés ; rendez-vous générique sans note et rien de privé dans ce qui est envoyé ; lien dans les deux sens ; rapprochement d'un import réel, instantané, renvoi sans effet ; déplacement (l'ancienne heure ne rapproche plus, la nouvelle si) ; annulation depuis l'agenda ; répétition et « la suite » annulée ; séance libre (même sport seulement) et « C'est fait », refusé à l'avance ; salle : arrivée puis montre, une seule séance ; droits.
- E2E `lot-05` « plan 42 » : modèle de départ ajusté, « Planifier dans l'agenda » depuis le modèle, bibliothèque filtrée par « + », répétition, séance libre, séance ⇄ rendez-vous, contenu envoyé vérifié, import rapproché sans double compte, suite annulée, Sport › Séances prévues, 390 px, axe.

**Non vérifié ici.** Un vrai calendrier iCloud et la montre d'Alex (seuil de trois heures à confirmer) ; une série répétée créée dans Apple Calendar n'est pas reconnue comme séances prévues (les répétitions viennent de SYLAS, une séance par date).

## Étape 43 — Objectifs et Hall of Fame

**Existant (vérifié sur `main` f53614c).** Un objectif sportif était soit un volume sur une période, soit une course datée (jour, distance, temps visé en minutes), réussie si une séance de la distance avait lieu ce jour-là ou le lendemain. Il s'ouvrait sur la fiche générique `/elements/[id]`, sans retour au sport. On pouvait le renommer, l'abandonner, le reprendre et le retirer ; ni épreuve, ni étapes, ni temps officiel. Surtout, **tout objectif atteint devenait un trophée du Hall of Fame**, d'office (règle « Trophées automatiques » et rattrapage du matin, code `objectif-sport-<id>`).

**Ce qui change.**

- **Objectif daté** : l'épreuve (« 20 km de Bruxelles »), le jour, la distance, la cible et son **allure** (« 2 h 00 min 00 s · 5:41 /km »), le **compte à rebours** (« dans 4 semaines et 2 jours », « c'était hier », « passée depuis 3 jours ») et l'état : à venir, aujourd'hui, date passée à confirmer, réalisé, résultat confirmé, abandonné.
- **Étapes** (jusqu'à 20) : un libellé, un jour facultatif, une distance facultative. Une étape avec distance est **atteinte seule** par la première sortie du sport de l'objectif d'au moins 97 % de cette distance depuis le début de la préparation ; sinon Alex la coche. Une étape dont le jour est passé est « en retard », jamais effacée. Changer la liste garde les coches manuelles (même libellé).
- **Progression** : étapes atteintes / total, et la plus longue sortie de la préparation face à la distance de l'épreuve (volume : la barre d'avant).
- **Fiche `/sport/objectifs/[id]`** : lien direct depuis Sport, Progrès, Course et le Hall of Fame ; fil Sport / Progrès (/ Course) et « Retour aux objectifs ». Modifier (titre, épreuve, jour, distance, temps visé), abandonner, reprendre, retirer (on revient aux progrès).
- **Résultat confirmé** : le temps officiel (« 1:58:30 »), ou celui de la séance trouvée. Possible le jour de la course ou après, même sans séance (couru sans montre) ; refusé pour une course à venir ou un objectif abandonné. Confirmer deux fois le même temps ne change rien. Une fois confirmé, le jour et la distance ne bougent plus. Changer le jour ou la distance d'une course **trouvée mais pas confirmée** la remet en cours.
- **Hall of Fame sur option, désactivée par défaut** (« Inscrire le résultat confirmé au Hall of Fame ») : un trophée n'arrive que si l'option est cochée **et** que le résultat est acquis — course au temps confirmé, ou volume atteint. Une seule fonction décide (`goalTrophyAward`), pour les trois chemins : la confirmation (ou la case cochée après coup), la règle « Trophées automatiques » (`sport.goal_achieved`, `sport.goal_confirmed`) et le rattrapage du matin. Même code qu'avant : **une seule inscription par résultat**, et un trophée retiré ne revient pas. Décocher l'option ne retire pas un trophée déjà gagné (l'écran le dit). Corriger le temps après l'inscription est refusé (le trophée garde son texte).
- **Préservé** : les médailles ne dépendent pas des objectifs et ne changent pas ; les trophées d'objectifs déjà gagnés restent, et la migration coche l'option de leurs objectifs (résultat tenu pour confirmé).
- **Droits** : `sport.goal.update` (étendu) et `sport.goal.step` en validation pour les agents ; `sport.goal.confirm` **interdit aux agents** (le résultat officiel est le fait d'Alex). Événement `sport.goal_confirmed`, sans contenu.

**Migration** `202612201939_objectifs_hall` : colonnes `event_name`, `hall_of_fame` (non par défaut), `result_confirmed_at`, `result_seconds` sur `sport_goals`, table `sport_goal_steps` ; mise à jour des objectifs qui ont déjà un trophée (option cochée). Rien de supprimé. Part de `main` ; indépendante de l'étape 42 (#167), seuls les fichiers de suivi se recouvrent.

**Tests.**

- Unitaires (+7, `sport-objectifs-43`) : compte à rebours, temps lus et écrits, allure, étapes atteintes seules, à la main ou en retard, plus longue sortie par sport, état d'un objectif daté.
- Intégration (+8, `sport-objectifs`) : création avec épreuve et étapes (option désactivée), étape atteinte par une sortie et cochée à la main ; modification champ par champ et coches gardées, refus d'un PATCH vide et d'une épreuve sur un volume ; abandon puis reprise, date passée, temps sans séance, aucun trophée sans l'option (règle et rattrapage compris), jour figé après confirmation ; course à venir refusée ; course trouvée remise en cours ; **même course reçue de Garmin et de l'iPhone, deux fois** → un résultat, puis une seule inscription malgré deux confirmations, la règle, le rattrapage et l'option recochée ; correction refusée après inscription, option décochée sans retrait, trophée retiré qui ne revient pas ; option cochée après coup et volume atteint inscrits une fois ; agent refusé, médailles inchangées.
- E2E `lot-05` « plan 43 » : création avec option décochée, lien direct et retour par Sport, étape, modification vers une date passée, abandon et reprise, temps officiel confirmé sans trophée, option cochée puis trophée, double envoi sans second trophée, retour du Hall of Fame vers la fiche, 1440 et 390 px, axe.

**Non vérifié ici.** Les objectifs réels d'Alex (la migration n'a tourné que sur des bases d'essai) ; la notification « Nouveau trophée » n'est pas envoyée pour une inscription faite par Alex lui-même (la règle trouve le code déjà pris).

## Étape 44 — Conseils facultatifs

**Existant (vérifié sur les branches des étapes 42 et 43, sur `main` f53614c).** Aucune proposition de semaine. Les règles locales existantes étaient la rotation de la salle (la suivante après la dernière faite), les jours d'entraînement (Sport › Plan), la forme du jour (version allégée le matin même), les objectifs (étape 43), les modèles de sortie et les séances prévues reliées à l'agenda (étape 42), et les créneaux libres de l'agenda (`busyBetween`). Côté IA, la politique (ADR 0024, 0028, 0048) ne prévoit aucun usage pour le sport : **rien du sport ni de la santé ne part chez un fournisseur**, et l'accord de l'API Strava interdit d'en nourrir une IA (§ 5.3).

**Ce qui change.**

- **Option « Proposer une semaine d'entraînement », coupée par défaut** (Sport › Plan, « Jours et forme »), par l'action existante `sport.settings.update`. Coupée : la page le dit et l'inscription est refusée.
- **`/sport/conseils`** (lien « Semaine proposée » sur Sport, palette ⌘K) : une semaine à la fois (`?semaine=`), séances autorisées cochables (salle, course), **calculée sur place par des règles écrites** (`coach.ts`, pur) :
  - **base** : séances par semaine des quatre semaines d'avant, plus une au plus ; **historique vide** : deux séances courtes (45 min), dit dans « Données manquantes » ;
  - ce qui est **déjà fait ou prévu** cette semaine compte, et son jour n'est jamais doublé ;
  - **objectif proche** (course dans la semaine) : deux footings au plus, repos la veille, récupération ensuite, pas de salle ; course dans 8 à 13 jours : ni sortie longue ni fractionné ; plus loin : une sortie longue en fin de semaine et une séance de qualité si l'historique le permet ;
  - objectif de course ou de course à pied : une séance sur deux en course ; sinon la part de course de l'historique ; objectif de volume en retard : une séance de plus ;
  - la salle suit la rotation (en sautant les séances types déjà prévues) ; un modèle de sortie absent est remplacé par un footing, jamais par une séance dure, et les raisons suivent la sortie réellement proposée ;
  - **heure** : l'habituelle de la section (médiane des débuts, au quart d'heure), sinon 18 h, dit ; **chevauchement** : 15 minutes de marge autour de chaque rendez-vous, décalée plus tard par demi-heure jusqu'à 21 h, puis plus tôt depuis 7 h, sinon déplacée à un autre jour d'entraînement libre, sinon pas proposée (dit).
- **Chaque suggestion explique** son jour, sa séance et son heure ; « Pourquoi » donne la base, la course visée, les données manquantes et le mode de calcul.
- **Mode local seul, et dit** : aucune voie IA conforme. Une IA réglée ailleurs dans SYLAS n'est pas utilisée ici, et un budget de l'IA épuisé est sans effet ; aucun appel, aucun coût. Le cache de Strava n'est jamais lu, ni aucune mesure de santé (la forme du jour reste celle du matin même). Aucune politique changée.
- **Prévisualisation puis validation** : chaque ligne se garde ou non, change de jour, d'heure, de durée ou de séance ; « Vérifier avant d'inscrire » montre exactement ce qui sera écrit ; « Inscrire dans l'agenda » passe par `sport.coach.apply` (mêmes droits que `sport.session.plan` : validation pour les agents), **tout ou rien**, chaque séance par `planSession` (étape 42). Le serveur refuse une ligne qui chevauche un rendez-vous ou une autre ligne, sort de la semaine ou du futur. Audit `sport.week_planned` (un nombre).

**Migration** `202612202103_conseils_entrainement` : `sport_settings.coach_enabled` (non par défaut). Part des étapes 42 et 43 : **à fusionner après #167 et #168**.

**Tests.**

- Unitaires (+11, `sport-conseils-44`) : heure habituelle, créneau autour d'un rendez-vous (plus tard, plus tôt, jamais passé) ; semaine depuis l'historique (rotation, sortie longue en dernier, heures) ; historique vide ; objectif proche ; course dans dix jours ; chevauchement (décalée, jour plein déplacé, deux suggestions jamais l'une sur l'autre) ; déjà fait ou prévu ; séances autorisées ; jours et modèles absents ; modèle manquant sans séance dure à la place.
- Intégration (+5, `sport-conseils`) : option coupée (rien proposé, inscription refusée) ; historique vide, puis **budget de l'IA épuisé et une sortie de 30 km dans le cache de Strava** sans aucun effet, zéro appel d'IA ; objectif proche avec l'heure habituelle de l'historique ; chevauchement décalé, inscription refusée tout ou rien (rendez-vous, deux lignes l'une sur l'autre, hors semaine), puis inscrite et jamais reproposée ; salle seule suivant la rotation.
- E2E `lot-05` « plan 44 » : page coupée par défaut, option activée dans Sport › Plan, semaine expliquée, une ligne déplacée sur un rendez-vous refusée sans rien écrire, corrigée, vérifiée puis inscrite, zéro appel d'IA, 1440 et 390 px, axe.

**Non vérifié ici.** Les vraies semaines d'Alex (règles éprouvées sur des données fictives) ; la durée d'une séance type est fixée à 60 minutes (une séance type n'a pas de durée en base).

## Étape 45 — Recette finale des 18 vues

**Existant (vérifié).** La suite de captures (`captures.spec.ts`) connaissait déjà les routes des six vues, sans comparaison ; `boutons.spec.ts` ouvre chaque page du menu ; `lot-14b` « plan 01 » à « plan 03 » prouvent la règle prioritaire (catégories, jamais des cartes projet ; Vacances en lecture sur Aujourd'hui), le menu M8 et les anciennes adresses ; les douze fenêtres ont chacune leur parcours (étapes 18 à 22). Aucune comparaison avec les maquettes ni matrice. Les références sont les artboards « Version 2 » et « Version 3 » du canevas « SYLAS — ergonomie et allègement », rendus à 1440 px pour la comparaison ; M1 et M8 ne sont pas jointes.

**Ce qui change.**

- **`tests/e2e/recette.spec.ts`** (projet `recette`, en dernier) : sur la démonstration, à 1440 et 390 px, les six vues (statut, un `h1`, aucune exception, aucun débordement, axe, régions dans l'ordre avec leurs boîtes, graphes) et les douze fenêtres (ouvertes depuis la page ou par lien direct, badge, croix, deux actions au plus, Échap, réouverture après actualisation, axe) ; menu M8 et catégories sur téléphone ; états vides des Finances. Captures et `recette.json` avec `SYLAS_E2E_CAPTURES`.
- **Matrice** référence / résultat / écart / correctif / preuve : [docs/recette/RECETTE-PLAN-UNIQUE.md](recette/RECETTE-PLAN-UNIQUE.md).
- **Écarts démontrés et corrigés** :
  - Finances et Habitudes à 390 px : deux tableaux qui défilent ne se prenaient pas au clavier (axe) — cadres focalisables et nommés ;
  - Prêt : deux repères généraux en retrait et sans séparateur, par une collision de classes CSS (`.pw-notes` des étapes 30 et 34) — classe propre `.pw-tax-notes` ;
  - Finances avec un budget coupé : la prévision manquait sans un mot — message et lien ; Aujourd'hui disait « Aucun budget branché » pour un budget coupé — texte exact ;
  - une fenêtre gérée ailleurs (un voyage ouvert depuis Aujourd'hui) ou sortie du fil restait sur « Chargement… » — « Fiche gérée ailleurs » / « Fiche introuvable ».
- **Écarts laissés** (données de démonstration, ou choix des étapes précédentes) : listés dans la matrice.

**Tests.** E2E `recette` (1 test, 18 vues × 2 largeurs) ; suite complète (voir la PR). Pas de test unitaire ni d'intégration nouveau : rien de pur ni de base n'a changé.

**Non vérifié ici.** Safari et Chrome réels (non accessibles d'ici : seul Chromium automatisé) ; les vraies données d'Alex ; M1 et M8 (non jointes) ; le rendez-vous médical (pas de rendez-vous de santé dans la démonstration).

## Hors plan — intégration du module Messages (19/12/2026)

Demande d'Alex du 19/12 : intégrer les travaux de Codex/ChatGPT (module Messages, relève Beeper du Mac, corrections Outlook et Gmail), unifier GitHub et prévenir les conflits entre agents. Ce n'est pas une étape du plan.

- **Fait (branche `integration/messages`, pull request vers `main`)** : module Messages à part des Mails, migrations Messages sous leur nom de production et noms horodatés pour la suite ([ADR 0054](decisions/0054-noms-de-migrations-horodates.md)), `db:check` en CI, agent Python 2.0 (unique implémentation, empreintes relues, mise à jour sans perdre la progression), indicateur de la relève dans SYLAS, diagnostic des branchements de mails, règles communes des agents ([AGENTS.md](../AGENTS.md)) ; dans le menu, Messages entre Mails et Contacts (choix d'Alex du 19/12). Détail : [évolution J](evolutions/2026-12-19-j-integration-messages.md).
- **Reste à faire sur le Mac, après validation d'Alex** : sauvegarde, déploiement, `agent.py update`, vérification de l'indicateur, révocation de l'ancien jeton Messages, retrait de l'extension Chrome.
