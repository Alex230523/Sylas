# `src/domains/travel` — module Voyages et souvenirs (lot 6)

Préparer, vivre et garder chaque voyage : itinéraire de lieux, checklist, budget et dépenses, photos d'Immich, carnet, grande carte hors ligne. Cahier des charges : [docs/cahier-des-charges/voyages.md](../../../docs/cahier-des-charges/voyages.md). Décision : [ADR 0030](../../../docs/decisions/0030-voyages-immich-et-carte.md).

TypeScript pur comme tout le cœur (ADR 0002). Les photos restent dans Immich : on ne garde que leurs métadonnées. Le connecteur est dans `src/connectors/immich.ts` (lecture) et `src/connectors/photos-accounts.ts` (branchement, vignettes) ; la règle « Carnet de voyage » dans `src/automations/memory-reminders.ts`. Ce module n'importe jamais le Hall of Fame : c'est le Hall of Fame qui lit les voyages (billets, pays, trophées).

## Fichiers

| Fichier                           | Rôle                                                                                                                                                                                                                                                                           | Pur ?                               |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------- |
| `countries.ts`                    | Les 249 codes ISO 3166-1 et le Kosovo, nommés en français (`Intl.DisplayNames`) ; code retrouvé depuis un nom anglais (Immich), français, néerlandais ou officiel                                                                                                              | oui                                 |
| `format.ts`                       | État d'un voyage (idée, à venir, en cours, passé) calculé depuis les dates, nuits, dates en français, compte à rebours, sortes de lieux, checklist type et ses échéances                                                                                                       | oui                                 |
| `geo.ts`                          | Distance, arrondi des coordonnées, photos regroupées par ville (centre, premier et dernier jour), cadre d'un ensemble de points                                                                                                                                                | oui                                 |
| `places.ts`                       | Lieux : création, modification, retrait, liste (par pays, visités), visites notées (premier et dernier jour, `travel.country_discovered`), lieux tirés des photos, pays visités (sur une période ou toujours)                                                                  | non                                 |
| `rides.ts`                        | Lot 20 : villes des trajets Uber et Bolt (export CSV ou JSON) — lecture tolérante, regroupement par ville, rapprochement d'une ville déjà sur la carte (nom ou 25 km), lieu `rides` sinon ; rien d'autre gardé                                                                 | non                                 |
| `trips.ts`                        | Voyages : liste, fiche, création (avec la checklist), modification, retrait ; étapes (ajout, ordre, retrait) ; voyages couvrant une date ; visites notées ; checklist (tâches) ; dépenses (Finances)                                                                           | non                                 |
| `photos.ts`                       | Photos d'Immich : fenêtre de recherche (un jour de plus de chaque côté), tri par jour local, photos au bord des dates, plafond (favorites d'abord), couverture, enregistrement d'une lecture, voyages à relire, photos et jours d'un voyage, photo connue ou non               | non                                 |
| `journal.ts`                      | Carnet : faits du voyage pour Claude, brouillon (jamais par-dessus Alex), texte d'Alex, voyages qui attendent leur carnet                                                                                                                                                      | non                                 |
| `shared-trips.ts`                 | Lot 16 : l'espace « Vacances » des proches — partager un voyage avec des proches (`shareTrip`), ce qu'ils en voient (itinéraire, checklist, photos ; jamais budget, dépenses ni carnet), ajouter et cocher ce qu'il y a à préparer                                             | non                                 |
| `pin-traveler.ts`                 | Atlas : lecture des exports Pin Traveler (épingles, lieux, voyages) — séparateurs, BOM, champs multilignes, dates civiles, zéro/vide/invalide, anomalies (fichier, ligne, cause, correction), homonymes, doublons probables, repères superposés, en-tête et étapes d'un voyage | oui                                 |
| `pin-traveler-import.ts`          | Atlas : aperçu sans écriture, import par lot (créé, rapproché, mis à jour, état d'avant et d'après), réimport sans doublon, annulation qui protège ce qu'Alex a touché, historique des lots                                                                                    | non                                 |
| `pin-traveler-deposits.ts`        | Atlas : dossier surveillé — dépôt par le Mac (aucun lieu écrit), aperçu, validation ou mise à l'écart par Alex, état et suspension                                                                                                                                             | non                                 |
| `continents.ts`                   | Atlas : continent de chaque code de pays (découpage M49), États de l'Union européenne                                                                                                                                                                                          | oui                                 |
| `stats.ts`                        | Atlas : statistiques vérifiables (chaque chiffre avec sa méthode, sa nature et ses éléments), tableau par année, chronologie et compteurs de la relecture                                                                                                                      | oui                                 |
| `atlas.ts`                        | Atlas : les faits lus en base (lieux, voyages, étapes, distance au domicile indiquée par la source)                                                                                                                                                                            | non                                 |
| `companions.ts`                   | Atlas : accompagnants d'un voyage ou d'une étape, notés par Alex                                                                                                                                                                                                               | non                                 |
| `network.ts`                      | Atlas : réseau international — résidence, rencontre, voyage commun ; regroupement par pays et ville, chiffres ; rien lu si le module Contacts est éteint                                                                                                                       | non (regroupement et chiffres purs) |
| `year-review.ts`                  | Atlas : « Mon année en voyages », sept séquences, version privée ou partageable                                                                                                                                                                                                | oui                                 |
| `review-video.ts`                 | Atlas : la vidéo du bilan — diapositives, déroulé, format et mise en lignes (pur ; le dessin et l'enregistrement se font dans le navigateur)                                                                                                                                   | oui                                 |
| `year-review-store.ts`            | Atlas : choix d'Alex pour le bilan, photos et dépenses des voyages d'une année                                                                                                                                                                                                 | non                                 |
| `place-card.ts`                   | Atlas : fiche d'une destination — visites, nuits cumulées, voyages qui la nomment, provenance d'origine, lieux proches et superposés                                                                                                                                           | non                                 |
| `answers.ts`                      | Atlas : réponses pour l'assistant (résumé, pays, lieu, année, souhaits), tirées des statistiques ; dit si le texte porte des noms libres                                                                                                                                       | non                                 |
| `reminders.ts`                    | Atlas : ce que lisent les rappels (voyages qui partent ou viennent de finir, ce qui attend) et la mémoire de ce qui a déjà été rappelé                                                                                                                                         | non                                 |
| `export.ts`                       | Atlas : exports CSV, JSON, GeoJSON et KML, complets ou expurgés ; formules CSV neutralisées ; pas de GPX sans trace réelle                                                                                                                                                     | construction pure, chargement non   |
| `map-svg.ts`, `world-110m.json`   | Atlas : la carte en image — un SVG autonome (pays visités colorés, un point par lieu, aucun nom) ; contours des pays de Natural Earth, refaits par `scripts/build-world-outlines.mjs`                                                                                          | construction pure, chargement non   |
| `map.ts`                          | Données de la carte : pins (visités, prévus) et pays                                                                                                                                                                                                                           | non                                 |
| `map-filter.ts`                   | Atlas : filtres de la carte (année, pays, sorte, statut, vue globe) lus dans l'adresse, choix proposés, pays d'une liste filtrée                                                                                                                                               | non                                 |
| `map-palette.ts`, `map-colors.ts` | Atlas : couleurs de la carte par statut — la palette fermée et ses règles (pur, lu aussi par le navigateur), puis ce qu'Alex a choisi, gardé en base                                                                                                                           | non                                 |
| `map-files.ts`                    | Fichiers de la carte hors ligne : chemins autorisés, lecture par morceaux (`Range`), état du fond posé sur le NAS                                                                                                                                                              | non                                 |
| `map-setup.ts`                    | Atlas : installation guidée du fond de carte — ce que SYLAS trouve dans le dossier (fond lu par son en-tête PMTiles : zoom, zone, fichier incomplet ; polices ; icônes) et quoi faire ; lecture seule                                                                          | non                                 |

## Tables (migration 0020)

| Table         | Contenu                                                                                                                                                                                                                                      |
| ------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `places`      | Un lieu par élément `place` : sorte, ville, région, pays (ISO), coordonnées, premier et dernier jour de visite, source (`manual`, `immich`, `booking`, `rides` depuis 0057), clé Immich ou « rides                                           | pays | ville » |
| `trips`       | Un voyage par élément `trip` : destination, dates (ou aucune), budget en centimes, carnet et sa source (`claude`, `alex`), couverture, dernière lecture des photos, photos au bord des dates (veille et lendemain, dans une ville du voyage) |
| `trip_stops`  | Les étapes, dans l'ordre : lieu, arrivée, départ, notes                                                                                                                                                                                      |
| `trip_photos` | Métadonnées des photos d'Immich : identifiant, prise de vue, jour local, GPS, ville, région, pays (nom et code), vidéo, favorite                                                                                                             |

Atlas (migration `202612241717_atlas_pin_traveler`) : `places.presence` (`to_confirm`, `confirmed`, `wishlist` ; NULL : la présence se lit dans les jours de visite), sortes `country` et `region`, source `pin_traveler` ; `travel_import_batches` (un lot, ses choix, ses comptes, son annulation), `travel_import_files` (empreinte du fichier et de son contenu trié), `travel_import_refs` (empreinte d'une ligne → lieu, voyage ou étape, libellés d'origine, état d'avant et d'après).

Atlas, lot 3 (même migration) : `trip_companions` (voyage, personne du carnet, étape ou tout le voyage, date de confirmation), `travel_year_reviews` (par année : ordre, séquences masquées, titre, conclusion — jamais le contenu).

Lot 16 (migration 0040) : `trip_members`, les proches avec qui un voyage est partagé (effacé avec le proche ou le voyage).

La checklist est faite de tâches (lien `prepares`) et les dépenses de transactions des Finances (lien `part_of`) : rien n'est recopié.

## Événements

- **Émis** : `travel.country_discovered` (rien d'autre : ni pays ni lieu), `travel.photos_read` (nombres), `travel.journal_drafted` (automatique ou non), plus `item.*` et `link.*`.
- **Émis (lot 16)** : `member.trip_shared` (nombre de proches).
- **Audit** : `members.trip_shared`, `travel.trip_removed`, `travel.place_removed` ; `photos.immich_connected` (version), `photos.immich_disconnected`.
- **Atlas** : `travel.import_applied`, `travel.import_undone` (des comptes, jamais un lieu ni une position) ; audit du même nom.
- **Atlas, lot 3** : `travel.companion_changed` (ajouté ou retiré, sans nom), `travel.year_review_saved` (l'année) ; audit `travel.companion_removed`.
- **Écoutés** : aucun. « Carnet de voyage » est programmé (10 h) ; « Trophées automatiques » (Hall of Fame) note les visites chaque matin.

## Règles

- Un voyage a deux dates ou aucune ; changer les dates efface les photos lues, relues au passage suivant.
- Le premier jour où l'on est dans un pays (étape, photo, billet) émet `travel.country_discovered` une seule fois.
- Une photo appartient à un voyage si son **jour local** (heure de l'appareil) est dans le voyage ; 5 000 photos au plus par voyage.
- Les lieux d'Immich sont une ville chacun (clé « pays|région|ville ») : relire ne crée pas de doublon.
- Le brouillon de Claude ne remplace jamais un carnet écrit par Alex.
- Une vignette n'est servie que pour une photo d'un voyage connu (`isKnownPhoto`).

- Atlas : un import ne supprime rien et n'écrase aucune correction d'Alex ; une épingle sans visite datée reste « à confirmer » tant qu'Alex n'a rien dit ; « confirmé » n'invente ni date ni séjour ; `visitedCountries` (trophées) ne compte que les visites datées, `mapData().atlasCountries` compte aussi les lieux confirmés.
- Atlas : l'empreinte d'une épingle est « pays | nom normalisé | position à cinq décimales » ; le numéro de ligne ne sert qu'au diagnostic.

## Limites

- Villes et pays tels qu'Immich les écrit (en anglais) ; le pays est retrouvé en code ISO pour l'affichage en français.
- La carte n'a que le fond posé sur le NAS (zoom 8 conseillé) : assez pour les villes, pas pour les rues.
- Pas de recherche dans les photos depuis SYLAS : c'est le rôle d'Immich.
