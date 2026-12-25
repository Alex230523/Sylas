# Atlas personnel — import Pin Traveler, statistiques, réseau et bilan annuel (lots 1 à 5)

**Demande** : « Construis mon atlas dans SYLAS » (prompt du 24/12/2026, 12 pages). Faire de Voyages une carte personnelle alimentée par Pin Traveler, utilisable sur le Mac et l'iPhone sans Immich ni NAS.

**Lot 1** : un parcours complet de l'import à la carte, avec réimport et annulation. **Lot 2** : les rapprochements (liens « note → lieu »), les statistiques et la chronologie avec relecture. **Lot 3** : le réseau international (fonction D) et « Mon année en voyages » (fonction E), les deux obligatoires. Les lots suivants sont listés en bas, avec ce qui les bloque.

## Chiffres de contrôle (corrigés)

Le prompt annonçait 357 épingles et 354 noms ; les fichiers joints le 24/12/2026 en ont **373** et **369**. Les contrôles retenus, vérifiés sur une base jetable avec les vrais exports (jamais versionnés) :

| Contrôle                          | Valeur                                                                     |
| --------------------------------- | -------------------------------------------------------------------------- |
| Épingles                          | 373 lignes, 15 colonnes, 38 codes de pays, toutes avec coordonnées         |
| `userPlaces`                      | même en-tête, aucune ligne : accepté, rien effacé                          |
| Voyages                           | 4 lignes = 1 voyage (11 nuits) et 3 étapes (3, 4, 4 nuits)                 |
| Visites comptées                  | 3 à 1, 370 à 0 ; aucune date ; 373 « Is Wishlisted » à `false`             |
| Homonymes gardés                  | trois paires (deux positions chacune)                                      |
| Doublon probable (**nouveau**)    | une paire, deux lignes à 2 m : la seconde attend une décision              |
| Repères superposés                | une paire                                                                  |
| Résultat du premier import        | 372 lieux créés, 1 en attente, 3 datés, 369 « à confirmer », 1 pays visité |
| Après « confirmer comme visités » | 369 confirmés sans date, 38 pays visités, aucun séjour inventé             |

Ces nombres ne sont écrits nulle part dans l'application : ce sont des contrôles de ce lot. Les noms des lieux et les dates ne sont pas repris ici (données personnelles).

## Ce qui a changé

- **Lecture** (`src/domains/travel/pin-traveler.ts`, pur) : CSV UTF-8 avec ou sans BOM, virgule, point-virgule ou tabulation, guillemets, champs sur plusieurs lignes, lignes vides. Fichiers reconnus par leurs colonnes (« userTrips 2.csv » est un export de voyages). Zéro, vide et invalide distingués. Dates civiles lues telles qu'écrites ; « 03/04/2025 » signalé ambigu. Chaque anomalie donne fichier, ligne, cause, correction possible. Pays, région, ville et nature distingués d'après la ligne.
- **Voyages** : la ligne sans pays ni position est l'en-tête du voyage (ni quatrième destination, ni étape en 0,0). Une étape hors des dates, sans position ou sans voyage n'est rattachée à rien. Nuits vérifiées par différence de dates. Les lieux nommés dans la note d'une étape sont proposés comme liens à confirmer, jamais comme étapes.
- **Aperçu, import, annulation** (`pin-traveler-import.ts`) : l'aperçu n'écrit rien ; l'import écrit un lot (fichiers et empreintes, créations, rapprochements, état d'avant et d'après) ; l'annulation, précédée d'un essai, ne retire que les apports du lot restés tels quels. Verrou contre deux imports simultanés.
- **Réimport** : même fichier → rien ; fichier réordonné → reconnu ; ligne disparue de l'export → rien n'est supprimé ; correction d'Alex → gardée ; lieu retiré par Alex → ne revient pas ; épingle renommée à la source au même endroit → même lieu.
- **Présence sans date** : `places.presence` (`to_confirm`, `confirmed`, `wishlist`). Case « Confirmer comme visités les lieux hors liste de souhaits sans visite datée », avec exceptions ligne par ligne ; sans choix, « À confirmer ». Confirmation aussi lieu par lieu dans Lieux.
- **Carte** : les épingles « à confirmer », « visité sans date » et « souhait » sont visibles, distinguées par la forme, le libellé et la couleur. Les pays visités se comptent sur les lieux datés ou confirmés (les trophées du Hall of Fame restent sur les visites datées).
- **Interface** : Voyages › Sources et imports (`/voyages/imports`), bouton « Importer » au-dessus de la carte, lien depuis la vue d'ensemble. Sélecteur multiple (Mac) ou Fichiers (iPhone).
- **Connexion directe** : non activée. Les tutoriels officiels (pintraveler.net/tutorials, lus le 24/12/2026) ne décrivent que l'export CSV — ni API, ni import, ni synchronisation. Aucun jeton de session, aucune interface privée, aucun envoi vers Pin Traveler.

## Lot 2 — rapprochements, statistiques, chronologie

- **Liens « note → lieu »** : l'aperçu propose, pour chaque lieu connu que la note d'une étape nomme, une case « Relier … à ce voyage ». Coché, le voyage « mentionne » le lieu (relation `mentions` existante) : ni étape, ni nuit, ni visite. Le lien peut se confirmer plus tard, en redéposant les mêmes fichiers ; il part avec l'annulation du lot ; la fiche du voyage le montre sous l'itinéraire.
- **Statistiques** (`/voyages/statistiques`, `src/domains/travel/stats.ts`, pur) : chaque chiffre s'ouvre sur sa méthode et sur les lieux, pays ou voyages qui le composent, et dit sa nature (exact, estimation, indisponible). Monde : pays et territoires (sur les 250 codes ISO), continents (découpage M49, `continents.ts`), Union européenne (sur 27), lieux, villes, voyages, séjours, à confirmer, souhaits. Géographie : couverture par continent, extrêmes nord, sud, est, ouest, lieu le plus loin du domicile (indication de la source, jamais additionnée), kilomètres entre étapes à vol d'oiseau, pays le plus exploré. Temps : nuits (union des nuits des voyages, sans double compte), durée médiane et moyenne, nouveaux pays, plus longue période sans voyage, lieux hors chronologie. Tableau année par année. Filtre par années ; la page dit toujours la période et la couverture.
- **Ce que les statistiques disent ne pas savoir** : capitales, Méditerranée (pas de référentiel), budget et souvenirs (pas encore reliés). Ces chiffres valent « indisponible », jamais zéro.
- **Chronologie** (`/voyages/chronologie`) : les événements datés par année (voyages avec leurs étapes, visites hors voyage, première visite documentée d'un pays), et à part les lieux visités sans date. « Rejouer » : curseur, lire et pause, vitesse ×1 ×2 ×4, retour au début, précédent et suivant, compteurs cumulés ou limités à l'année. Les liaisons entre étapes sont dites estimées ; deux voyages ne sont jamais reliés. La liste par année est la version statique.
- **Règle commune** : un lieu confirmé sans date compte depuis toujours, dans aucune année ; un lieu à confirmer ne compte nulle part.

Avec les vrais exports, tout confirmé : 38 pays sur 250, 4 continents, 18 États de l'Union sur 27, 372 lieux, 1 voyage daté, 11 nuits, 131 km entre étapes à vol d'oiseau, une seule année au tableau. C'est un historique partiel et la page le dit.

## Lot 3 — réseau international et bilan annuel

- **Accompagnants** (`companions.ts`, table `trip_companions`) : sur la fiche d'un voyage, Alex note une personne du carnet, pour tout le voyage ou pour une étape. Jamais déduit d'un mail, d'une photo ou d'un événement commun. Un voyage qui a reçu un accompagnant n'est plus retiré par l'annulation d'un lot.
- **Réseau** (`/voyages/reseau`, `network.ts`) : trois liens géographiques distincts — résidence (adresse actuelle du carnet, non datée), rencontre (le lieu écrit dans une rencontre, situé seulement s'il nomme un lieu connu de Voyages ou un pays), voyage commun (accompagnant noté). Par pays puis par ville ; une personne sans ville reste au niveau du pays ; une personne compte une fois, quel que soit son nombre de liens. Filtres : lien, cercle ou projet, pays, personne. Chiffres : pays avec contacts, rencontres par pays, voyages partagés, compagnons les plus fréquents.
- **Accès réciproque** : la fiche d'un contact (vue géographique) mène à son réseau de voyages ; la fiche d'un voyage distingue ses accompagnants des contacts qui vivent sur place (V7 C9, inchangé).
- **Droits** : tout vient du module Contacts. Éteint, `travelNetwork` ne lit rien du carnet, la page le dit, le bilan perd sa séquence Rencontres, et la fiche d'un voyage n'affiche plus d'accompagnants. Vérifié en intégration.
- **« Mon année en voyages »** (`/voyages/bilan`, `year-review.ts` pur, sans modèle d'IA) : sept séquences — ouverture, découvertes, parcours, moments, rencontres, budget, conclusion. Diaporama (lire, pause, précédent, suivant, vitesse, plein écran, flèches du clavier, glissement du doigt) et version complète statique sous le diaporama. Une séquence sans matière est absente et la page dit pourquoi.
- **Version partageable** : un aperçu expurgé — sans budget, sans nom de contact (des comptes par pays), sans lien vers SYLAS. Le budget n'apparaît que sur demande, avec le module Finances, jamais dans le partage.
- **Choix d'Alex** (table `travel_year_reviews`) : ordre des séquences, séquences masquées, titre, conclusion. Le contenu se recalcule à chaque lecture ; ces choix restent.
- **Formats réellement disponibles** : PDF par l'impression du navigateur. Cartes PNG et vidéo : pas encore. Aucune publication.

Avec les trois seuls CSV, le bilan 2025 montre trois étapes et 11 nuits, se présente comme un historique partiel, et ne place aucune épingle non datée dans l'année.

## Lot 4 — fiche d'une destination et exports ouverts

- **Fiche d'une destination** (`/voyages/lieux/[id]`, `place-card.ts`) : depuis une épingle de la carte, d'une liste ou d'un chiffre, on arrive sur sa fiche — statut, première et dernière visite, séjours datés, nuits cumulées (somme des étapes, jamais l'intervalle entre deux visites), voyages qui y passent, voyages qui la nomment, personnes associées (résidence, rencontre, voyage commun ; seulement si le module Contacts est allumé), lieux à moins de 25 km, repères superposés, correction du lieu. Apple Plans et Google Maps s'ouvrent sur demande seulement.
- **Provenance affichée** : nom d'origine, alias, rattachement, libellés d'origine du pays et de la région, description, visites comptées par la source, distance au domicile indiquée par la source. Ces champs étaient gardés depuis le lot 1 ; ils se lisent maintenant.
- **Exports** (Voyages › Sources et imports › Exporter, `export.ts`, route `/api/voyages/export`) : CSV des lieux, CSV des voyages et étapes, JSON, GeoJSON, KML. Chaque format existe en version complète et en version expurgée (lieux visités seulement, positions arrondies au centième de degré, sans note, alias, distance au domicile ni provenance). Les liaisons entre étapes sont marquées « estimées ». Les cellules CSV qui ressembleraient à une formule sont neutralisées. Le journal d'audit note le format et des comptes, jamais un lieu.
- **GPX** : refusé avec une explication. Il est réservé aux traces réelles et SYLAS n'en enregistre pas.

## Lot 5 — carte à grande échelle

- **Couche groupée** (`src/components/travel/atlas-map.tsx`) : les lieux deviennent une couche de la carte, regroupés sous leur nombre tant qu'ils se chevauchent. Un clic sur un groupe zoome et le découpe ; des repères exactement superposés ne se séparent jamais, le clic les liste. Couleur par statut (jetons du design system), points creux pour prévu, à confirmer et souhait, légende écrite sous la carte, liaisons entre étapes en pointillés (estimées), plein écran, respect de la réduction des animations.
- **Quand elle s'applique** : au-delà de 200 lieux, ou dès que deux pins se toucheraient (`pinsWouldOverlap`, cible de 24 px). En dessous, l'ancienne carte reste (un bouton par pin, atteignable au clavier). La liste sous la carte reste l'équivalent texte dans les deux cas.
- **Constat fait en posant un fond de carte** : avec des lieux voisins, l'ancienne carte échouait au contrôle d'accessibilité (cibles qui se recouvrent). Le passage à la couche groupée dès que deux pins se touchent le corrige.
- **Relecture sur la carte** : dans Chronologie, la carte suit le curseur — les lieux et les liaisons de ce qui a commencé dans la fenêtre. La carte n'est pas refaite à chaque pas : seule sa source change.
- **Réseau sur la carte** : dans Réseau, une pastille par ville et par lien (y habite, rencontré là, voyage commun), placée seulement si Voyages connaît la ville avec une position. Les autres restent dans la liste, et la page les compte.
- **Fond de test** : `tests/e2e/atlas-carte.spec.ts` ne tourne qu'avec `SYLAS_E2E_MAP_DIR`. Ici, le fond a été assemblé à partir d'échantillons publics : les polices et icônes de `protomaps/basemaps-assets` et l'extrait d'exemple de la spécification PMTiles (`protomaps/PMTiles`, `spec/v3`), renommé `monde.pmtiles`. Il ne couvre qu'une petite zone : la couche, les groupes, les clics et les liaisons sont vérifiés ; l'allure du fond mondial complet ne l'est pas.

## Lot 6 — dossier surveillé du Mac

- **Le chemin** : Alex exporte depuis Pin Traveler (geste manuel) et pose les CSV dans `iCloud Drive/SYLAS/Imports/PinTraveler/`. Le service du Mac (`mac/voyages/agent.py`) attend que chaque fichier soit entièrement arrivé, l'envoie à SYLAS en HTTPS, puis le range dans « Traités » ou « Erreurs ». Dans SYLAS, le dépôt **attend** : Voyages › Sources et imports › Dossier surveillé du Mac montre le même aperçu qu'un import manuel, et seul « Confirmer l'import » écrit. « Écarter » n'écrit rien.
- **Ce que le jeton permet** : une nouvelle portée « Voyages » (Réglages › Raccourcis). Elle n'ouvre que `POST /api/capture/voyages`, donc l'action `travel.import.deposit`. Elle ne lit rien, ne valide rien, n'importe rien ; les tests le vérifient action par action.
- **Ce qui est gardé** : le texte des fichiers d'un dépôt reste en base tant qu'il attend, pas après (validé ou écarté : seuls les noms de fichiers restent). Des fichiers sans rien de nouveau sont notés « rien de nouveau » et leur texte n'est pas gardé. Le même envoi répété ne fait qu'une ligne.
- **État et suspension** : dernière tentative, dernier dépôt accepté, raison du dernier refus (une phrase, jamais un contenu). « Suspendre » fait refuser les dépôts (409) : l'agent laisse alors les fichiers en place et réessaiera.
- **Docker et iCloud** : le conteneur n'a aucun accès à iCloud. C'est le service du Mac qui pousse, et il ne lit que ce dossier, sans suivre les liens ni descendre dans les sous-dossiers. Il ne supprime jamais un fichier.
- **Cœur** : `src/domains/travel/pin-traveler-deposits.ts` ; actions `travel.import.deposit`, `travel.deposit.apply`, `travel.deposit.dismiss`, `travel.watch.pause` ; événements `travel.import_deposited` et `travel.watch_changed` (des comptes) ; audit `travel.deposit_dismissed`. Un lot né d'un dépôt porte le mode « dossier surveillé » et s'annule comme un autre.

## Lot 7 — l'assistant lit l'atlas

- **Outil « voyages »** (lecture seule, `src/domains/travel/answers.ts`) : « resume » (pays, continents, Union européenne, lieux, voyages, nuits, kilomètres), « pays » (jours et nuits documentés, première et dernière visite datée), « lieu » (statut et visites), « annee », « souhaits ». Les chiffres sont ceux de Voyages › Statistiques : l'assistant ne calcule rien.
- **Jours dans un pays** : jours du calendrier couverts par les étapes datées et les jours de visite, chacun compté une fois ; un séjour en cours s'arrête à aujourd'hui, un voyage à venir ne compte pas. Sans visite datée, la réponse dit « INCONNU », jamais zéro ; les lieux confirmés sans date et « à confirmer » sont annoncés à part.
- **Texte importé** : une réponse faite de chiffres, de dates et de noms de pays du référentiel ne marque pas la conversation. Dès qu'elle rend des noms de lieux ou de voyages (détail d'un pays, lieu, souhaits), elle part entre `<donnees_externes>` et la conversation est marquée : propositions et actions y sont bloquées, comme après la lecture d'un mail.
- **Agents** : l'outil est ouvert aux agents qui ont le module Voyages (`AGENT_READS`). Module éteint : rien n'est lu. Prompt `assistant-v3`.

## Lot 8 — automatisations

Quatre règles au centre d'automatisations (`src/automations/travel-reminders.ts`), allumées par défaut, sans Claude. Aucune n'envoie de message à qui que ce soit : ce sont des notifications pour Alex, sans titre de voyage, nom de lieu ni nom de personne (écran verrouillé).

| Règle                    | Quand                     | Ce qu'elle fait                                                                                                                                            |
| ------------------------ | ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Export déposé par le Mac | À la réception d'un dépôt | Prévient qu'un export attend la validation. Rien pour un dépôt sans nouveauté.                                                                             |
| Avant un départ          | Chaque jour, 8 h 15       | Voyage qui part dans les 7 jours : si des personnes du carnet vivent dans un pays de ses étapes, le dit une fois, avec leur nombre et un lien vers Réseau. |
| Après un retour          | Chaque jour, 9 h 10       | Voyage fini depuis 7 jours au plus : rappelle une fois d'exporter depuis Pin Traveler. Seulement si un import Pin Traveler existe.                         |
| Atlas à relire           | Le dimanche, 10 h 30      | Une fois par mois au plus : nombre de lieux « à confirmer » et de dépôts en attente depuis plus de trois jours.                                            |

Ce qui a été rappelé est retenu dans `travel_reminders` (une sorte et une clé, aucun contenu). « Avant un départ » ne retient rien tant qu'il n'y a personne à signaler : une fiche ajoutée le lendemain compte encore. Carnet éteint : la règle ne tourne pas.

## Lot 9 — filtres de la carte et vue globe

- **Filtres** (`src/domains/travel/map-filter.ts`, pur) : année, pays, sorte, statut (plusieurs à la fois). Ils s'appliquent à la carte **et** aux listes en dessous (pays visités, lieux visités, à confirmer, souhaits, prévus), et marchent sans fond de carte et sans JavaScript : c'est un formulaire dont le résultat est dans l'adresse (`/voyages/carte?annee=2025&pays=MA&statut=visited`). Un rechargement ou un lien garde le filtre. Une ligne dit combien de lieux sont affichés sur combien.
- **Année** : un lieu ne garde que son premier et son dernier jour de visite ; il répond à une année si l'un des deux y tombe, pas pour les années entre les deux. Un lieu sans date ne répond à aucune année. La page le rappelle quand ce filtre est actif.
- **Listes de choix** : seulement ce qui existe dans les lieux d'Alex (années, pays, sortes, statuts présents). Une valeur inconnue dans l'adresse est ignorée.
- **Liaisons** : avec un filtre d'année, seules celles des voyages de cette année ; avec un filtre de pays, de sorte ou de statut, aucune (elles pointeraient vers des lieux cachés).
- **Globe** : « Vue › Globe » passe la carte en sphère (`vue=globe`), mêmes groupes et mêmes clics ; le choix est gardé avec les filtres. Le globe utilise toujours la couche groupée, même sous 200 lieux.

## Migration

`202612241717_atlas_pin_traveler.sql` : sortes `country` et `region`, source `pin_traveler`, colonne `places.presence`, tables `travel_import_batches`, `travel_import_files`, `travel_import_refs`, `trip_companions`, `travel_year_reviews`, `travel_import_deposits`, `travel_import_watch`, `travel_reminders` ; portée de jeton `voyages`. Retour arrière manuel décrit en tête du fichier. **Pas appliquée en production.**

## Tests

- Unitaires `tests/unit/pin-traveler.test.ts` (12) : séparateurs, BOM, champs multilignes, dates (dont ambiguës et 29 février), zéro/vide/invalide, export vide, 0 et 1 ligne, colonnes inconnues, fichier étranger, sans GPS, homonymes, doublon probable, repères superposés, en-tête de voyage, étapes orphelines, voyage sur deux années, noms accentués.
- Intégration `tests/integration/pin-traveler.integration.ts` (10) : aperçu sans écriture ; lot écrit ; import identique sans effet ; confirmation avec exception puis annulation (9 lieux rendus) ; fichier réordonné avec **dix ajouts**, une correction locale et une suppression à la source → exactement 10 créations, 0 suppression ; annulation qui garde un lieu renommé et un lieu relié à un voyage ; doublon fusionné ; renommage à la source ; lieu retiré qui ne revient pas ; rapprochement d'un lieu d'une autre source et état rendu à l'annulation ; deux imports simultanés ; fichier étranger et proche refusés ; 10 000 lignes.
- Bout en bout `tests/e2e/atlas-import.spec.ts` (4) : de la carte à l'aperçu, confirmation, import, carte et liste, réimport, essai puis annulation, écran de 390 px, axe.
- Mesure (bac à sable Linux, 2 cœurs, PostgreSQL 18 embarqué) : 10 000 épingles — aperçu 0,2 s, import 22 s, réimport 0,5 s, 340 Mo. **À remesurer sur le M1 Pro.**

- Lot 2 — unitaires `tests/unit/atlas-stats.test.ts` (7) : chaque code de pays dans un seul continent, totaux de toujours et d'une période, nuits qui se chevauchent, lieu vu deux fois sans séjour inventé, distances, chiffres indisponibles, base vide, ordre de la chronologie, compteurs de la relecture. Intégration : statistiques et chronologie lues en base, lien « mentionne » confirmé puis annulé. Bout en bout : case de lien, pages Statistiques et Chronologie, période, axe.

- Lot 3 — unitaires `tests/unit/atlas-review.test.ts` (6) : lieu écrit situé ou non, deux homonymes non tranchés, personne liée à deux cercles, rencontrée dans une ville et domiciliée dans une autre, comptée une fois ; bilan partiel, partage expurgé, choix gardés, sans carnet, année vide. Intégration `tests/integration/atlas-reseau.integration.ts` (5) : accompagnant (doublon, étape inconnue, proche refusé), trois liens distincts lus en base, voyage à venir non placé, retrait, module Contacts éteint puis rallumé, choix du bilan gardés après recalcul. Bout en bout : accompagnant noté et retiré, page Réseau et filtre, diaporama, réglages, aperçu de partage sans nom, axe.

- Lot 4 — unitaires `tests/unit/atlas-export.test.ts` (4) : formules neutralisées, CSV avec BOM, GeoJSON et KML valides, liaison estimée, version expurgée. Intégration : fiche (visite, nuits, provenance, voisins, repères superposés), exports lus en base, GPX refusé, audit sans nom. Bout en bout : de la carte à la fiche, d'une fiche à sa voisine, téléchargements, version expurgée sans position précise, axe.

- Lot 5 — unitaire : deux pins qui se toucheraient ou non (`pinsWouldOverlap`). Bout en bout `tests/e2e/atlas-carte.spec.ts` (3, avec un fond posé) : 274 lieux en couche groupée, aucun bouton par lieu, groupes et liaisons dessinés, clic sur le plus gros groupe qui zoome, relecture (2 puis 5 lieux), réseau sur la carte, aucune erreur de page, axe.

- Lot 6 — Python `mac/voyages/test_agent.py` (13, dossiers temporaires et réponses simulées, joué par la CI) : fichier stable avant envoi, fichier encore en écriture ou pas descendu d'iCloud, liens et sous-dossiers ignorés, refus rangé dans « Erreurs », SYLAS injoignable ou suspendu → fichiers laissés en place puis réessai, fichier trop gros ou illisible, plus de six fichiers, BOM, deux rangements la même seconde, état sans jeton ni contenu. Intégration `tests/integration/atlas-depots.integration.ts` (11) : dépôt sans écriture, doublon, aperçu, jeton limité au dépôt, validation (lot « dossier surveillé », texte effacé), annulation du lot, rien de nouveau, écarté, fichier étranger, suspension, jeton de portée. Bout en bout : jeton créé dans Réglages, dépôt par l'API, aperçu, validation, dépôt écarté, suspension, axe.

- Lot 7 — unitaires `tests/unit/atlas-answers.test.ts` (12) : jours comptés une fois, pays en français, en anglais ou par code, durée inconnue, pays à confirmer ou absent, voyage à venir, séjour en cours, homonymes non tranchés, année, résumé, souhaits, texte hostile jamais rendu hors balises. Intégration `tests/integration/atlas-assistant.integration.ts` (7) : l'outil sur une base importée, conversation marquée ou non, paramètres invalides, aucune écriture, module éteint.

- Lot 8 — intégration `tests/integration/atlas-rappels.integration.ts` (7) : départ sans personne sur la route, départ signalé une fois sans titre ni nom, carnet éteint, retour (sans import, à blanc, une fois, ni trop ancien ni du jour), atlas à relire une fois par mois, dépôt ancien compté, dépôt signalé une fois par le moteur et pas pour un dépôt sans nouveauté, essai à blanc sans écriture.

- Lot 9 — unitaires `tests/unit/atlas-map-filter.test.ts` (7) : sans filtre, année (première ou dernière visite, jamais entre les deux), combinaisons, valeurs inconnues ignorées, choix proposés, pays d'une liste filtrée, adresse relue à l'identique. Bout en bout : filtres par pays, année et statut sans fond de carte, rechargement, « Tout afficher », axe ; avec un fond posé, globe, filtre qui réduit les points de la couche, retour à plat.

Résultats : `npm run check`, `npm run test:integration`, `npm run db:check -- origin/main`, et `npm run test:e2e -- --project=atlas-import` (26 tests avec `socle`) passent. **La chaîne de bout en bout complète n'a pas été lancée ici** (seulement `socle` et `atlas-import`) : la CI de la pull request la joue.

## Ce qui reste, dans l'ordre du prompt

| Lot                                     | État                                             | Ce qui manque                                                                                                                                                                                                                                                                                                                                                                                                          |
| --------------------------------------- | ------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Dossier iCloud surveillé                | livré (lot 6), **agent jamais lancé sur un Mac** | À essayer sur le Mac : droits d'accès à iCloud Drive pour le service, réveil par `WatchPaths`. Pas de page « Réglages › Connecteurs » : l'état est dans Voyages › Sources et imports                                                                                                                                                                                                                                   |
| Statistiques manquantes                 | à faire                                          | Capitales et Méditerranée (référentiels), budget (Finances), souvenirs (Immich), frontières, âge à la découverte                                                                                                                                                                                                                                                                                                       |
| Carte : couleurs réglables              | à faire                                          | Couleurs modifiables par statut ; filtres et globe livrés au lot 9 ; fluidité à 10 000 points à mesurer sur le M1 Pro ; allure du globe avec un fond mondial complet jamais vue                                                                                                                                                                                                                                        |
| Fond de carte guidé, sans NAS           | à faire                                          | Le chemin du fond est déjà réglable ; manque l'installation guidée (poids, licence, zoom)                                                                                                                                                                                                                                                                                                                              |
| Fiche : souvenirs et souhaits détaillés | à faire                                          | Photos, dépenses, météo, évaluation, favori ; priorité, saison, budget et tâches d'un souhait                                                                                                                                                                                                                                                                                                                          |
| Réseau : rappels                        | à faire                                          | Pas de date de confirmation pour une adresse (le carnet n'en garde pas) ; pas de « relations masquées » dans le carnet ; rappel avant un départ non automatisé                                                                                                                                                                                                                                                         |
| Bilan : images et vidéo                 | à faire                                          | Cartes PNG, vidéo silencieuse, photo de couverture au choix ; activités sportives dans « Moments »                                                                                                                                                                                                                                                                                                                     |
| Automatisations                         | livré (lot 8)                                    | Pas de règle « par import » : l'import est déjà un geste d'Alex, avec son compte rendu. Trophées « Nouveau pays » (corrigé le 25/12) : un pays importé avec une visite datée a son trophée au passage du matin, daté de la visite ; un pays confirmé **sans date** n'en a pas, parce qu'un trophée porte un jour et que SYLAS n'en invente pas (`tests/integration/atlas-trophees.integration.ts`). À décider par Alex |
| Exports en image                        | à faire                                          | PDF, PNG haute résolution et SVG d'une carte mondiale, annuelle, régionale ou par voyage                                                                                                                                                                                                                                                                                                                               |

## Limites connues de ce lot

- Dossier surveillé : l'agent du Mac n'a été joué qu'avec des dossiers temporaires et des réponses simulées, sous Linux. Le Trousseau, `launchctl`, le réveil par `WatchPaths` et l'autorisation d'accès à iCloud Drive pour `/usr/bin/python3` n'ont pas été essayés sur un Mac.
- Un fichier déjà déposé puis validé n'est pas représenté s'il est redéposé à l'identique, même après l'annulation de son lot : il faut alors l'importer à la main.

- La sorte est déduite de la ligne : une ville-État sort en « Région », une île ou un massif en « Ville ». Se corrige dans Lieux ; un réimport ne l'écrase pas.
- Annuler un lot retire les lieux en les archivant (comme « Retirer »), pas en les effaçant de la base.
