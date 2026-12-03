# 0030 — Voyages : les photos restent dans Immich, la carte vit sur le NAS

- **Date** : 2026-12-03
- **Statut** : Acceptée
- **Lot** : 06

## Contexte

Le module Voyages du lot 6 doit préparer un voyage (itinéraire, réservations, budget, checklist), le garder (photos, lieux, billets, carnet) et poser un pin par lieu visité sur une grande carte. Le plan directeur nomme Immich pour le GPS des photos et prévoyait d'ajouter de la RAM au NAS avant de l'installer.

Choix d'Alex au démarrage : **installer Immich** sur le NAS ; **la carte sur le NAS** (aucun service de cartes extérieur) ; les réservations **proposées, validées par lui** ; un carnet **rédigé par Claude**, qu'il réécrit.

Trois contraintes en découlent : SYLAS n'est joignable que par Tailscale et ne doit dépendre d'aucun service de tuiles extérieur ; des milliers de photos ne doivent pas être recopiées dans la base de SYLAS ; la clé d'Immich ouvre toute la photothèque, elle ne doit jamais atteindre le navigateur.

## Décision

- **Un voyage est un élément `trip`**, avec des dates (ou aucune : c'est une idée), une destination, un budget en centimes, un carnet. Son état (idée, à venir, en cours, passé) se **calcule** depuis les dates, il n'est jamais stocké.
- **L'itinéraire est fait de lieux** (éléments `place`, table `places`) : une ville, une salle, un hôtel… avec un pays (code ISO 3166-1, nom en français par `Intl.DisplayNames`) et des coordonnées facultatives. Un lieu garde son premier et son dernier jour de visite ; le premier lieu d'un pays émet `travel.country_discovered` (sans dire lequel).
- **La checklist est faite de tâches** reliées au voyage (lien `prepares`), datées avant le départ ; **les dépenses sont des transactions des Finances** reliées au voyage (lien `part_of`), comparées au budget. Le voyage ne recopie ni l'une ni l'autre.
- **Immich tourne sur le NAS** (profil Docker `photos` : serveur, machine learning, Valkey, PostgreSQL d'Immich, images épinglées par empreinte) ; son interface est joignable par Tailscale sur le port 8030 (Caddy). Il faut **au moins 6 Go de RAM libres** : ajouter 4 Go au NAS avant d'activer le profil.
- **Le connecteur « Immich »** lit, toutes les heures, les photos des voyages qui en ont besoin (jamais lus ; en cours ; finis depuis moins de 30 jours et lus il y a plus de 6 heures), cinq voyages par passage, par `POST /api/search/metadata` (Immich 3.2 ou plus récent, curseur). Il cherche sur une fenêtre large (fuseaux de +14 h à −12 h) puis ne garde que les photos dont le **jour local** est dans le voyage, 5 000 au plus (les favorites d'abord).
- **SYLAS ne garde que des métadonnées** (`trip_photos` : identifiant, jour, GPS, ville, région, pays). Les images restent dans Immich. Les photos regroupées par ville deviennent des lieux (`source = 'immich'`, une ville = un lieu, rejouable) et, si le voyage n'a pas d'itinéraire, ses étapes.
- **Les vignettes passent par SYLAS** (`/api/voyages/photos/[id]`) : la route vérifie que la photo appartient à un voyage connu, ajoute la clé d'Immich côté serveur, n'accepte que JPEG, WebP, AVIF ou PNG de 5 Mo au plus, sans suivre de redirection. Le navigateur ne voit jamais la clé et ne peut pas demander une photo hors des voyages.
- **La clé d'Immich** est créée dans Immich avec les seules permissions `asset.read` et `asset.view`, chiffrée en base comme les autres secrets (ADR 0007) ; la brancher demande une connexion de moins de 10 minutes.
- **La carte est hors ligne** : MapLibre GL (rendu dans le navigateur) et un fichier PMTiles (extrait du fond Protomaps, déposé dans `data/carte` du NAS), avec les polices et pictogrammes de Protomaps. Les fichiers sont servis par SYLAS (`/api/carte/...`, chemins attendus seulement, requêtes `Range` de 16 Mo au plus). Sans fichier, l'écran le dit et montre les lieux en liste.
- **Le carnet de voyage** : à la fin d'un voyage (et après la lecture des photos, trois jours au plus), la règle « Carnet de voyage » envoie à Claude Sonnet **des faits seulement** (dates, étapes, nombre de photos par jour et par ville, dépenses par catégorie, billets) et range le brouillon. Il ne remplace jamais un texte écrit par Alex.

## Conséquences

- La photothèque reste où elle est, sauvegardée par Immich lui-même (sa base est vidée chaque nuit dans `library/backups`) et par la sauvegarde de SYLAS (`BACKUP_IMMICH=1`, sans vignettes ni vidéos réencodées).
- La carte fonctionne sans Internet, mais son fond est figé : on le remplace en déposant un nouveau fichier (une fois par an suffit).
- Un voyage sans dates n'a pas de photos ; un voyage dont les dates changent relit ses photos.
- Immich nomme villes et pays en anglais : le pays est retrouvé en code ISO (`countryCodeFromName`), la ville s'affiche telle qu'Immich l'écrit.

## Alternatives écartées

- **Recopier les photos dans SYLAS** : double stockage, double sauvegarde, et des données personnelles de plus à protéger.
- **Ouvrir Immich au navigateur avec la clé** (ou un lien partagé) : la clé ou le lien donnerait toute la photothèque.
- **Une carte en ligne** (OpenStreetMap, Mapbox, MapTiler) : chaque ouverture dirait à un tiers où Alex a voyagé, et SYLAS dépendrait d'un service extérieur.
- **Leaflet avec des images de tuiles** : il faudrait générer et stocker des millions d'images ; PMTiles tient dans un seul fichier.
- **Créer seul le voyage depuis un mail de réservation** : un mail est un contenu extérieur (injection de prompt) ; voir l'[ADR 0031](0031-hall-of-fame.md).
