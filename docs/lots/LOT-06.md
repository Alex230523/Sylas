# Lot 06 — Mémoire de vie

- **Branche** : `lot-06-memoire-de-vie` (partie de `lot-05-sport-journal` : la pull request se fusionne **après** celles des lots 03, 04 et 05)
- **Livré le** : 3 décembre 2026, pour recette
- **Modules** : Voyages et souvenirs (difficulté 4/5, urgence 2/5), Hall of Fame et objectifs (difficulté 3/5, urgence 2/5)
- **Plan directeur** : « Préparer, vivre et garder chaque voyage, avec la grande carte des lieux visités » ; « la mémoire des réussites : trophées automatiques, billets, frise de vie, objectifs annuels ». Sources : Immich (GPS des photos), mails de réservation, Finances, Sport, liste « Lore » de Notion (importée au lot 1).
- **Choix d'Alex au démarrage** : **installer Immich** sur le NAS ; la **carte sur le NAS** (aucun service de cartes extérieur) ; les réservations **proposées, validées par lui** ; un carnet **rédigé par Claude**, qu'il réécrit.

## Périmètre livré

| Fonction                                                                                         | Où dans le code                                                                                              | Où dans l'interface                              |
| ------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------ | ------------------------------------------------ |
| Voyages (idée, à venir, en cours, passés), budget, checklist type en tâches                      | `src/domains/travel/trips.ts`, `format.ts`                                                                   | Voyages, fiche d'un voyage, cockpit              |
| Itinéraire d'étapes, lieux (pays en français), visites et pays découverts                        | `src/domains/travel/trips.ts`, `places.ts`, `countries.ts`                                                   | Fiche d'un voyage, Voyages › Lieux               |
| Dépenses : transactions des Finances reliées au voyage, comparées au budget                      | `tripSpending`, `linkTripTransaction` (`trips.ts`), `spendingBetween` (`src/domains/finances/overview.ts`)   | Fiche d'un voyage                                |
| Immich sur le NAS (profil `photos`), photos des voyages par leur jour local, vignettes par SYLAS | `src/connectors/immich.ts`, `immich/api.ts`, `photos-accounts.ts`, `src/domains/travel/photos.ts`, `geo.ts`  | Réglages › Photos et carte, fiche d'un voyage    |
| Grande carte hors ligne (MapLibre + PMTiles posé sur le NAS), pins visités et prévus             | `src/components/memory/world-map.tsx`, `src/domains/travel/map.ts`, `map-files.ts`, `/api/carte/[...chemin]` | Voyages › Carte                                  |
| Carnet de voyage : brouillon de Claude (faits seulement), réécrit par Alex                       | `src/domains/travel/journal.ts`, `src/ai/prompts/travel-journal.ts`, règle « Carnet de voyage »              | Fiche d'un voyage                                |
| Billets (15 sortes), rattachés seuls au voyage de leurs dates                                    | `src/domains/halloffame/tickets.ts`                                                                          | Hall of Fame › Billets, fiche d'un voyage        |
| « Réservation → tout se range » : mail lu par Claude sans outil, proposition validée par Alex    | `src/domains/halloffame/bookings.ts`, `src/ai/prompts/booking.ts`, proposition `file_booking`                | Assistant (propositions), Hall of Fame › Billets |
| Trophées automatiques (une fois chacun) et trophées à soi                                        | `src/domains/halloffame/trophies.ts`, règle « Trophées automatiques »                                        | Hall of Fame, cockpit                            |
| Bucket list (liste « Lore »), idée du mois                                                       | `src/domains/halloffame/bucket.ts`, `ideas.ts`, `src/ai/prompts/monthly-idea.ts`, règle « Idée du mois »     | Hall of Fame › Bucket list, cockpit              |
| Objectifs de l'année mesurés seuls, rythme                                                       | `src/domains/halloffame/goals.ts`, `format.ts`                                                               | Hall of Fame › Objectifs                         |
| Frise de vie, récap annuel et texte du cadre hexagonal                                           | `src/domains/halloffame/timeline.ts`, `recap.ts`, `src/ai/prompts/year-frame.ts`, règle « Récap annuel »     | Hall of Fame › Frise, Hall of Fame › Récap       |

## Décisions prises dans ce lot

- [ADR 0030](../decisions/0030-voyages-immich-et-carte.md) — Les photos restent dans Immich (profil Docker `photos`, clé `asset.read` + `asset.view`) ; SYLAS n'en garde que les métadonnées et sert les vignettes lui-même ; la carte est hors ligne (MapLibre et un fichier PMTiles sur le NAS) ; checklist en tâches et dépenses des Finances reliées, rien de recopié ; le carnet est rédigé par Claude à partir de faits et réécrit par Alex.
- [ADR 0031](../decisions/0031-hall-of-fame.md) — Un mail de réservation est lu par Claude sans outil et devient une proposition : rien n'est créé avant le clic d'Alex ; un trophée automatique a un code unique ; objectifs, récap et idée du mois calculés depuis les modules ; un texte d'Alex n'est jamais remplacé.
- Les propositions de l'assistant gagnent une sorte : `file_booking`.
- `sport.skill_progressed` porte désormais l'identifiant de la compétence (le trophée la nomme sans la deviner).

## Modèle de données

- **0020_voyages** : `places`, `trips`, `trip_stops`, `trip_photos`.
- **0021_hall_of_fame** : `tickets`, `booking_extractions`, `trophies`, `life_goals`, `year_recaps`, `monthly_ideas`.
- Nouveaux événements : `travel.country_discovered`, `travel.photos_read`, `travel.journal_drafted`, `hof.ticket_filed`, `hof.booking_read`, `hof.trophy_earned`, `hof.bucket_checked`, `hof.goal_achieved`, `hof.recap_computed`, `hof.idea_proposed`.
- Nouvelles actions d'audit : `travel.trip_removed`, `travel.place_removed`, `photos.immich_connected`, `photos.immich_disconnected`, `hof.ticket_removed`, `hof.trophy_removed`.
- Cinq règles au centre d'automatisations (36 au total) : « Réservation → tout se range », « Trophées automatiques », « Idée du mois », « Récap annuel », « Carnet de voyage ». Quatre usages de l'IA : `reservations` et `idee-du-mois` (Haiku), `carnet` et `recap` (Sonnet).
- Un connecteur : `immich` (toutes les heures, cinq voyages par passage).

Détail par table : [ARCHITECTURE.md](../ARCHITECTURE.md#modèle-de-données-lot-06), [src/domains/travel/README.md](../../src/domains/travel/README.md), [src/domains/halloffame/README.md](../../src/domains/halloffame/README.md).

## Nouvelles dépendances

| Paquet                | Version exacte | Pourquoi                                                                                                                                                          |
| --------------------- | -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `maplibre-gl`         | 6.20.0         | Dessiner la carte vectorielle dans le navigateur (WebGL), sans service extérieur ; licence BSD-3 ; son « worker » est copié dans `public/carte` à la construction |
| `pmtiles`             | 4.5.0          | Lire le fond de carte (un seul fichier sur le NAS) par morceaux, via la route `/api/carte` ; licence BSD-3                                                        |
| `@protomaps/basemaps` | 5.7.2          | Le style du fond de carte Protomaps (thème sombre, noms en français) ; licence BSD-3                                                                              |

Les trois ne sont chargées que par la page Carte (import dynamique) : aucune autre page ne grossit. Immich, lui, est une image Docker (profil `photos`), versions épinglées dans `deploy/compose.yaml`.

## Mise à jour sur le NAS

Dans le dossier `deploy/` du NAS, après la fusion (lots 03, 04 et 05 d'abord) et `git pull` :

1. Le secret d'Immich : `openssl rand -hex 32 > secrets/immich_db_password` ([installer-immich.md](../runbooks/installer-immich.md#1-le-secret)).
2. `docker compose build` puis `docker compose up -d` (migrations 0020 et 0021).
3. **RAM** : vérifier au moins 6 Go libres (sinon ajouter la barrette d'abord), puis Immich : [installer-immich.md](../runbooks/installer-immich.md) (profil `photos`, compte, app iPhone, clé de SYLAS, Réglages › Photos et carte).
4. La carte : [carte-sur-le-nas.md](../runbooks/carte-sur-le-nas.md) (extrait du monde au zoom 8, polices et icônes dans `data/carte`).
5. Vérifier la place sur la Storage Box (`BACKUP_IMMICH=1`), puis une sauvegarde manuelle : « … + Immich ».
6. Voyages : saisir les voyages passés (dates) pour que leurs photos, lieux et pays se rangent ; Hall of Fame › Objectifs : les objectifs de l'année.

## Ce qui n'est volontairement pas dans ce lot

- **Mode absence** (maison et réponse automatique pendant un voyage) : avec la maison connectée (lot 9).
- **Livres lus** dans le récap : avec l'Inventaire (lot 8).
- **Recherche dans les photos, visages, albums** : c'est Immich qui les fait ; SYLAS n'en montre que les photos d'un voyage.
- **Lecture des billets PDF par Claude** : seul le corps du mail est lu ; le PDF part dans Documents (et Paperless).
- **Gravure du cadre** : le texte est prêt, l'envoi au graveur reste manuel.

## Limites connues

- Immich demande environ 4 Go de RAM de plus ; sa première sauvegarde de l'iPhone prend des heures.
- Les villes et pays d'Immich sont en anglais : le pays s'affiche en français (code ISO), la ville telle qu'Immich l'écrit.
- Une photo prise hors des jours d'un voyage (heure de l'appareil) n'y entre pas ; un voyage sans dates n'a pas de photos.
- La carte n'a que le niveau de détail du fichier posé (zoom 8 conseillé : villes, pas les rues) ; son fond est figé jusqu'au prochain fichier.
- La lecture des réservations, le carnet, le cadre de l'année et l'idée du mois demandent la clé Claude ; sans elle (ou plafond atteint), réservations et carnet attendent le passage suivant, le cadre et l'idée sont faits par SYLAS seul. Un billet se range toujours à la main.

## Recette

Liste complète : [VERIFICATION-06.md](../recette/VERIFICATION-06.md).
