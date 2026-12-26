# Voyages et souvenirs

| Lot | Difficulté | Urgence | État                       | Identifiant |
| --- | ---------- | ------- | -------------------------- | ----------- |
| 6   | 4/5        | 2/5     | Livré, en recette (lot 06) | `voyages`   |

Préparer, vivre et garder chaque voyage, avec la grande carte des lieux visités.

## Fonctionnalités

- Planificateur : itinéraire, réservations, budget, checklist. — **Livré** ([ADR 0030](../decisions/0030-voyages-immich-et-carte.md)) : voyages en idée (sans dates), à venir, en cours ou passés ; itinéraire d'étapes (un lieu chacune, existant ou nouveau, avec ses dates et ses notes, dans l'ordre) ; billets et réservations du Hall of Fame rattachés seuls par leurs dates ; budget comparé aux dépenses des Finances reliées au voyage ; checklist type (papiers, assurance, logement, transport, sac, maison) en tâches datées avant le départ.
- Grande carte avec un pin par lieu visité. — **Livré** : carte hors ligne (MapLibre et un fichier PMTiles déposé sur le NAS), pins des lieux visités et prévus, pays visités ; sans fond de carte, la liste des lieux. Lot 20 : les villes des trajets Uber et Bolt (export RGPD déposé dans Réglages › Exports) s'y ajoutent, sans doubler une ville déjà connue.
- Billets et photos rattachés seuls. — **Livré** : billets par leurs dates ; photos d'Immich par le jour local de la prise de vue (métadonnées seulement, vignettes servies par SYLAS), regroupées en lieux ville par ville, photo de couverture choisie seule ou par Alex. Les photos de la veille du départ et du lendemain du retour prises dans une ville du voyage (fuseau, vol de nuit, date saisie d'un jour trop court) ne sont pas rangées d'office : la fiche du voyage les compte et propose d'élargir ses dates d'un clic.
- Trains de la SNCB. — **Livré au lot 20** : jusqu'à six trajets habituels (deux gares chacun), leurs prochains trains (heure, retard, voie, durée, correspondances, train supprimé) et les perturbations qui nomment une de leurs gares, dans Voyages et dans Aujourd'hui. Lus chez iRail à la demande, sans compte ; rien des horaires n'est gardé.
- Trains vers un rendez-vous. — **Livré au lot 20** : avec une gare de départ habituelle (Voyages › Trains), Aujourd'hui propose, pour les deux prochains rendez-vous des 36 heures dont le lieu nomme une autre gare (« Gare de Namur », une adresse à Namur, « Bruxelles-Midi »), les deux derniers trains qui arrivent un quart d'heure avant.
- Contacts sur place (Communication V7, C9, 22/12/2026). — **Livré** : sur la page d'un voyage, les contacts dont une adresse actuelle est dans une ville des étapes ou de la destination, puis dans le même pays, avec la raison, « Préparer un message » et « Proposer un rendez-vous » ; aucune présence supposée aux dates du séjour, rien partagé avec les autres voyageurs, module Contacts allumé seulement.
- Atlas personnel : import Pin Traveler (24/12/2026). — **Premier lot livré** ([évolution](../evolutions/2026-12-24-e-atlas-pin-traveler.md), [pas à pas](../runbooks/importer-pin-traveler.md)) : les exports CSV (épingles, lieux, voyages) s'importent depuis Voyages › Sources et imports, avec un aperçu avant écriture, la confirmation des lieux sans visite datée, un réimport sans doublon et l'annulation d'un lot. La carte montre aussi les lieux « à confirmer », « visités sans date » et « souhaits », sans Immich ni NAS. **Deuxième lot livré** : liens « note → lieu » à confirmer, statistiques vérifiables (Voyages › Statistiques : chaque chiffre s'ouvre sur sa méthode et ses éléments) et chronologie avec relecture (Voyages › Chronologie). **Troisième lot livré** : accompagnants d'un voyage, réseau international (Voyages › Réseau : qui y habite, qui tu y as rencontré, avec qui tu y as voyagé) et « Mon année en voyages » (Voyages › Mon année : diaporama, version complète, aperçu de partage sans nom ni budget, PDF par l'impression). **Quatrième lot livré** : fiche d'une destination (`/voyages/lieux/[id]` : visites, personnes, provenance, lieux proches) et exports ouverts en CSV, JSON, GeoJSON et KML, complets ou expurgés. **Cinquième lot livré** : carte à grande échelle — au-delà de 200 lieux ou dès que deux pins se toucheraient, les lieux deviennent une couche groupée (effectifs, clic pour ouvrir, liaisons estimées en pointillés, légende) ; la relecture et le réseau s'affichent sur la carte. **Sixième lot livré** : dossier surveillé — le service du Mac (`mac/voyages/`) dépose les exports posés dans `iCloud Drive/SYLAS/Imports/PinTraveler/` avec un jeton de portée « Voyages » ; rien n'est importé avant la validation d'Alex dans Sources et imports. **Septième lot livré** : l'assistant lit l'atlas par l'outil « voyages » (pays, jours et nuits documentés dans un pays, une année, un lieu, les souhaits), en lecture seule, avec ce qui est inconnu dit comme tel. **Huitième lot livré** : quatre automatisations (export déposé par le Mac, avant un départ, après un retour, atlas à relire), en notifications sans titre ni nom, sans aucun envoi. **Neuvième lot livré** : filtres de la carte (année, pays, sorte, statut) gardés dans l'adresse et appliqués aussi aux listes, et vue globe. **Dixième lot** ([évolution](../evolutions/2026-12-24-i-atlas-fond-de-carte.md)) : installation guidée du fond de carte (Réglages › Fond de carte), sans NAS et sans téléchargement par SYLAS. **Onzième lot** ([évolution](../evolutions/2026-12-25-a-atlas-couleurs-de-la-carte.md)) : couleurs de la carte réglables par statut, dans une palette fermée. **Douzième lot** ([évolution](../evolutions/2026-12-25-c-atlas-statistiques-suite.md)) : capitales visitées, pays méditerranéens, dépenses et photos des voyages dans les statistiques. **Treizième lot** ([évolution](../evolutions/2026-12-25-d-atlas-carte-en-image.md)) : la carte en image (SVG autonome, PNG fabriqué par le navigateur), monde entier ou resserrée, d'une année, complète ou expurgée. La vidéo du bilan de l'année s'enregistre dans le navigateur (Mon année). Restent : la photo de couverture du bilan, et les trophées des pays sans date (décision d'Alex).
- Atlas : liste de souhaits (25/12/2026). — **Livré** ([évolution](../evolutions/2026-12-25-e-atlas-souhaits.md)) : Voyages › Souhaits compare les lieux où aller un jour (priorité, saison et année visées, durée, budget, coût par jour, épargne) ; « En faire un voyage » crée le voyage avec ce lieu pour étape ; le fil « souhait → voyage prévu → réalisé » reste lisible. Le détail d'un souhait va aussi à l'assistant et dans l'export complet ([évolution](../evolutions/2026-12-26-a-atlas-favoris-souhaits-suite.md)). Un souhait garde aussi des liens (jamais lus par SYLAS) et des compagnons du carnet, qui deviennent les accompagnants du voyage ([évolution](../evolutions/2026-12-26-d-atlas-souhaits-liens-compagnons.md)). Chaque souhait qui vise une année est comparé à l'agenda : jours déjà pris et plus longue suite libre, en estimation ([évolution](../evolutions/2026-12-26-f-atlas-souhaits-agenda.md)). Un souhait a aussi ses tâches, de vraies tâches qui rejoignent la checklist du voyage ([évolution](../evolutions/2026-12-26-h-atlas-souhaits-taches.md)). Des documents (jamais de santé) se relient aussi à un souhait ([évolution](../evolutions/2026-12-26-j-atlas-souhaits-documents.md)).
- Atlas : fiche d'un lieu (25/12/2026). — **Livré** ([évolution](../evolutions/2026-12-25-f-atlas-fiche-lieu.md)) : favori et note de 1 à 5 donnés par Alex, visite passée ajoutée à la main, fusion de deux fiches du même lieu après un aperçu (la fiche ouverte est gardée, l'autre absorbée ; ne se défait pas d'un geste). Les favoris se filtrent sur la carte ; favori et note sont dans l'export complet ([évolution](../evolutions/2026-12-26-a-atlas-favoris-souhaits-suite.md)). La fiche porte en couverture une photo prise sur place, relue dans les photos des voyages ([évolution](../evolutions/2026-12-26-c-atlas-couverture-d-un-lieu.md)). Reste : visites distinctes saisies à la main.
- Atlas : sport et sources d'un voyage (25/12/2026). — **Livré** ([évolution](../evolutions/2026-12-25-g-atlas-sport-et-sources.md)) : la fiche d'un voyage liste les séances de sport faites pendant ses dates (par les dates seulement, rien d'écrit, module Sport allumé) et dit, source par source, si elle a servi, si elle est disponible, éteinte ou pas branchée. Le sport entre aussi dans les statistiques (« Sport en voyage », une estimation) et dans le parcours de « Mon année », version privée seulement ([évolution](../evolutions/2026-12-25-j-atlas-sport-statistiques-bilan.md)). Reste : rapprochement par le lieu.
- Budget dans une autre monnaie (25/12/2026). — **Livré** ([évolution](../evolutions/2026-12-25-h-voyages-budget-autre-monnaie.md)) : le budget d'un voyage peut être prévu dans une autre monnaie, avec un taux et son jour notés par Alex ; il se compare alors en euros aux dépenses (toujours en euros, celles du compte). Sans taux, pas de comparaison. Une dépense reliée à deux voyages compte une fois dans un total. Aucun taux n'est cherché ailleurs.
- Couverture du bilan de l'année (26/12/2026). — **Livré** ([évolution](../evolutions/2026-12-26-b-atlas-couverture-du-bilan.md)) : « Mon année » porte la photo de couverture d'un voyage de l'année — automatique (le plus de favorites) ou choisie par Alex, ou aucune ; jamais dans l'aperçu de partage ; rien sans Immich branché ; la vidéo du bilan ouvre sur elle. Reste : la couverture d'un lieu.
- Carnet de voyage. — **Livré** : brouillon rédigé par Claude Sonnet à la fin du voyage, à partir des faits seulement ; Alex le réécrit, son texte n'est jamais remplacé.

## Données et connecteurs

- **Immich** (profil Docker `photos` sur le NAS, clé d'API `asset.read` + `asset.view`) : métadonnées des photos des voyages (jour, GPS, ville, pays), vignettes. Pas à pas : [installer-immich.md](../runbooks/installer-immich.md).
- **Fond de carte** : fichier PMTiles de Protomaps, polices et pictogrammes, dans `data/carte` du NAS. Pas à pas : [carte-sur-le-nas.md](../runbooks/carte-sur-le-nas.md).
- **Mails de réservation** : par le Hall of Fame (« Réservation → tout se range », [ADR 0031](../decisions/0031-hall-of-fame.md)).
- **Finances** : transactions reliées au voyage (lecture seule).
- **iRail** (lot 20) : gares, trajets et perturbations de la SNCB, API ouverte et gratuite. Seuls les identifiants des deux gares partent, depuis le serveur ; réponse gardée une minute en mémoire (un jour pour la liste des gares). `SYLAS_IRAIL_URL=off` coupe tout appel.

## Automatisations

| Automatisation   | Déclencheur → résultat                                                                                                 | Lot | État  |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------- | --- | ----- |
| Carnet de voyage | Fin d'un voyage → photos Immich, lieux, dépenses et billets regroupés, résumé rédigé par l'IA, pins ajoutés à la carte | 6   | Livré |
| Mode absence     | Voyage en cours → maison en mode absence, réponse automatique de mail proposée                                         | 9   |       |

Les photos sont lues par le connecteur « Immich » (toutes les heures, cinq voyages par passage) ; la règle « Carnet de voyage » (10 h) attend leur lecture trois jours au plus, et écrit sans photos si Immich n'est pas branché. Les visites des lieux (premier et dernier jour) sont notées chaque matin par « Trophées automatiques ».

## Éléments

Types inscrits dans la table `items` (catalogue `src/lib/items/kinds.ts`) : `trip` (Voyage), `place` (Lieu). Les photos ne sont **pas** des éléments.

## Liens avec les autres modules

Hall of Fame (billets, trophées « nouveau pays », objectifs de l'année), Tâches (checklist, lien `prepares`), Finances (dépenses, lien `part_of`), Agenda (événements créés par une réservation), Mails (réservations), Cockpit (voyage en cours ou prochain, compte à rebours), Maison connectée (mode absence, lot 9).

## Notes

Les photos restent dans Immich : SYLAS n'en garde que les métadonnées, et la clé d'Immich ne quitte jamais le serveur. La carte ne demande rien à Internet. Le carnet part chez Claude sous forme de faits (dates, étapes, nombres de photos par ville, dépenses par catégorie, billets) ; jamais une photo ni une coordonnée.

Lot 16 — espace « Vacances » des proches : Alex partage un voyage avec les proches qui en sont (Réglages › Proches) ; ils en voient l'itinéraire, la checklist et les photos, et en écriture ajoutent et cochent ce qu'il y a à préparer (tâches d'Alex reliées au voyage). Jamais le budget, les dépenses ni le carnet.

## Points ouverts

- RAM du NAS : Immich demande au moins 6 Go libres ; à ajouter avant d'activer le profil `photos`.
- Mode absence : avec la maison connectée (lot 9).
- Pas de reconnaissance de visages ni de recherche dans les photos depuis SYLAS : c'est le rôle d'Immich.

## Contrat du module

Détail technique : [src/domains/travel/README.md](../../src/domains/travel/README.md).

- **Tables** (migration 0020) : `places`, `trips`, `trip_stops`, `trip_photos` ; migration 0030 : photos au bord des dates (`trips.edge_photos_before`, `edge_photos_after`).
- **Événements émis** : `travel.country_discovered`, `travel.photos_read`, `travel.journal_drafted`, plus `item.*`, `link.*` et `connector.sync_*`.
- **Événements écoutés** : aucun ; le carnet est programmé (10 h) et les visites sont notées par « Trophées automatiques » (7 h 15).
- **Écrans** : `/voyages`, `/voyages/[id]`, `/voyages/carte`, `/voyages/lieux`, Réglages › Photos et carte (`/reglages/photos`), panneau « Voyages » du cockpit.
- **Routes** : `/api/voyages` (+ `/[id]`, `/[id]/etapes`, `/[id]/etapes/[etapeId]`, `/[id]/checklist`, `/[id]/depenses`, `/[id]/depenses/[transactionId]`, `/[id]/photos`, `/[id]/couverture`, `/[id]/carnet`), `/api/voyages/lieux` (+ `/[id]`), `/api/voyages/photos/[assetId]`, `/api/voyages/immich`, `/api/carte/[...chemin]`.
- **Connecteurs** : `src/connectors/immich.ts`, `immich/api.ts`, `photos-accounts.ts`.
- **Atlas** : tables `travel_import_batches`, `travel_import_files`, `travel_import_refs`, colonne `places.presence` ; écrans `/voyages/imports`, `/voyages/statistiques`, `/voyages/chronologie`, `/voyages/reseau`, `/voyages/bilan`, `/voyages/lieux/[id]` ; route `/api/voyages/export` ; routes `/api/voyages/imports` (+ `/apercu`, `/[id]`) ; actions `travel.import.apply`, `travel.import.undo`, `travel.companion.add`, `travel.companion.remove`, `travel.year_review.save` ; événements `travel.import_applied`, `travel.import_undone` ; tests `pin-traveler.test.ts`, `atlas-stats.test.ts`, `pin-traveler.integration.ts`, `atlas-import.spec.ts`.
- **Souhaits** : table `travel_wishes` (une ligne par lieu souhaité : détail, jour du souhait, voyage né du souhait), `travel_wish_links` et `travel_wish_companions` (liens et compagnons, attachés au souhait). Aucun contenu dans les événements `travel.wish_*`.
- **Fiche d'un lieu** : colonnes `places.favorite` et `places.rating` ; fusion dans `src/domains/travel/place-merge.ts`.
- **Bilan de l'année** : `travel_year_reviews` garde aussi le choix de la couverture (`cover_trip_id`, `cover_hidden`) ; aucune photo n'est copiée.
- **Tests** : `tests/unit/voyages.test.ts`, `tests/integration/voyages.integration.ts` (faux Immich), parcours E2E « lot-6 ».
- **Recette** : [VERIFICATION-06.md](../recette/VERIFICATION-06.md).
