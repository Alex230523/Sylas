# Atlas personnel — import Pin Traveler (premier lot)

**Demande** : « Construis mon atlas dans SYLAS » (prompt du 24/12/2026, 12 pages). Faire de Voyages une carte personnelle alimentée par Pin Traveler, utilisable sur le Mac et l'iPhone sans Immich ni NAS.

**Ce lot** : le premier de l'ordre de livraison demandé — un parcours complet de l'import à la carte, avec réimport et annulation. Les lots suivants sont listés en bas, avec ce qui les bloque.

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

## Migration

`202612241224_atlas_pin_traveler.sql` : sortes `country` et `region`, source `pin_traveler`, colonne `places.presence`, tables `travel_import_batches`, `travel_import_files`, `travel_import_refs`. Retour arrière manuel décrit en tête du fichier. **Pas appliquée en production.**

## Tests

- Unitaires `tests/unit/pin-traveler.test.ts` (12) : séparateurs, BOM, champs multilignes, dates (dont ambiguës et 29 février), zéro/vide/invalide, export vide, 0 et 1 ligne, colonnes inconnues, fichier étranger, sans GPS, homonymes, doublon probable, repères superposés, en-tête de voyage, étapes orphelines, voyage sur deux années, noms accentués.
- Intégration `tests/integration/pin-traveler.integration.ts` (10) : aperçu sans écriture ; lot écrit ; import identique sans effet ; confirmation avec exception puis annulation (9 lieux rendus) ; fichier réordonné avec **dix ajouts**, une correction locale et une suppression à la source → exactement 10 créations, 0 suppression ; annulation qui garde un lieu renommé et un lieu relié à un voyage ; doublon fusionné ; renommage à la source ; lieu retiré qui ne revient pas ; rapprochement d'un lieu d'une autre source et état rendu à l'annulation ; deux imports simultanés ; fichier étranger et proche refusés ; 10 000 lignes.
- Bout en bout `tests/e2e/atlas-import.spec.ts` (4) : de la carte à l'aperçu, confirmation, import, carte et liste, réimport, essai puis annulation, écran de 390 px, axe.
- Mesure (bac à sable Linux, 2 cœurs, PostgreSQL 18 embarqué) : 10 000 épingles — aperçu 0,2 s, import 22 s, réimport 0,5 s, 340 Mo. **À remesurer sur le M1 Pro.**

Résultats : `npm run check` (1 127 tests), `npm run test:integration` (126 fichiers), `npm run db:check -- origin/main`, et `npm run test:e2e -- --project=atlas-import` passent. **La chaîne de bout en bout complète n'a pas été lancée ici** (seulement `socle` et `atlas-import`) : la CI de la pull request la joue.

## Ce qui reste, dans l'ordre du prompt

| Lot                                       | État    | Ce qui manque                                                                                                                    |
| ----------------------------------------- | ------- | -------------------------------------------------------------------------------------------------------------------------------- |
| Liens « note → lieu » confirmés           | à faire | Proposés dans l'aperçu ; les enregistrer demande une relation (`mentions`) dans `src/lib/items/relations.ts`                     |
| Dossier iCloud surveillé                  | à faire | Agent du Mac (`mac/`), transfert authentifié, dossiers en attente/traités/erreurs ; le cœur accepte déjà `mode = watched_folder` |
| Réglages › Connecteurs › Voyages          | à faire | Carte « Pin Traveler » avec mode réel, dernière tentative, dernier succès                                                        |
| Chronologie, statistiques, « rejouer »    | à faire | Dépend des dates : aujourd'hui un seul voyage est daté                                                                           |
| Carte à 10 000 points, globe, filtres     | à faire | Les pins sont des boutons HTML : fluide à 373, pas à 10 000 ; passer à une couche GeoJSON groupée de MapLibre                    |
| Fond de carte guidé, sans NAS             | à faire | Le chemin du fond est déjà réglable ; manque l'installation guidée (poids, licence, zoom)                                        |
| Fiche destination, souhaits détaillés     | à faire |                                                                                                                                  |
| Réseau international (fonction D)         | à faire | S'appuie sur « Contacts sur place » (V7 C9) et les rencontres du CRM                                                             |
| « Mon année en voyages » (fonction E)     | à faire | Avec les trois CSV : trois étapes et 11 nuits, à présenter comme un historique partiel                                           |
| Automatisations, outils de l'assistant    | à faire |                                                                                                                                  |
| Exports CSV, JSON, GeoJSON, KML, PDF, PNG | à faire | Neutraliser les formules CSV à l'export                                                                                          |

## Limites connues de ce lot

- La sorte est déduite de la ligne : une ville-État sort en « Région », une île ou un massif en « Ville ». Se corrige dans Lieux ; un réimport ne l'écrase pas.
- Les champs Alias, Parent, Description et compteurs sont gardés avec la provenance (`travel_import_refs.source_fields`) mais pas encore affichés sur une fiche.
- Annuler un lot retire les lieux en les archivant (comme « Retirer »), pas en les effaçant de la base.
