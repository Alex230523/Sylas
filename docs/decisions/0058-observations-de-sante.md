# 0058 — Mesures de santé : des observations à leur heure, la valeur du jour comme projection

- **Date** : 2026-12-24
- **Statut** : Acceptée (Alex, 24 décembre 2026)
- **Lot** : hors lot (socle « Santé, Sport et objets connectés », lot A)

## Contexte

`health_metrics` garde **une valeur par sorte et par jour** ([ADR 0028](0028-sport-apple-sante-et-strava.md)) : assez pour les tuiles d'Aujourd'hui, la forme du jour et les habitudes. Alex veut suivre sa composition corporelle, sa tension et d'autres mesures avec des appareils qu'il choisira au fil du temps (balance, tensiomètre…), sans dépendre d'une marque. Une valeur par jour ne suffit plus : deux pesées le même jour, une tension (deux chiffres de la même prise), une mesure par membre, deux appareils pour la même mesure. Il faut aussi savoir d'où vient chaque valeur.

Vérifié le 24 décembre 2026 dans la documentation de Health Auto Export (help.healthyapps.dev, « Health Metrics ») : format commun `{ name, units, data: [{ date, qty, source }] }`, le champ `source` « quand il est disponible » ; `blood_pressure` porte `systolic` et `diastolic` ; noms en minuscules avec des tirets bas. Les noms `body_fat_percentage`, `body_mass_index`, `lean_body_mass`, `height`, `waist_circumference`, `blood_oxygen_saturation` et `respiratory_rate` suivent cette règle mais **ne figurent pas dans la page lue** et n'ont pas été vus dans un envoi réel.

## Décision

**Une couche d'observations horodatées (`health_observations`) à côté de `health_metrics`, qui reste la valeur du jour des neuf mesures d'origine.**

- **Catalogue** (`src/domains/health/catalog.ts`) : chaque sorte a une unité, une famille, une nature (mesure, estimation, calcul, indice d'une marque), une règle pour la valeur du jour (dernière ou moyenne, **jamais de somme**), un nombre de décimales et des bornes **techniques** (pas des seuils de santé). Masse maigre, masse musculaire et masse musculaire squelettique sont trois sortes ; l'indice de graisse viscérale d'une marque n'est pas converti en kilos et est masqué par défaut. Une sorte sans source branchée est définie (`sourced: false`) mais rien n'est affiché ni créé pour elle.
- **Observation** : sorte, instant, jour local (Europe/Brussels), décalage horaire **lu** dans la date (jamais déduit), source d'entrée (`apple_health`, `garmin`, `file`, `manual`), membre éventuel, numéro de prise (les sortes d'une balance au même instant), version d'import. **Chiffrés ensemble** (`health:observation:<id>:data`, [ADR 0024](0024-sante-chiffree.md)) : la valeur, l'unité, la nature et la provenance détaillée (application ou appareil, qui dit ce qu'Alex possède). Une provenance inconnue reste inconnue.
- **Pas de doublon** : le même échantillon (sorte, instant, source, membre) renvoyé ne crée rien ; une valeur différente pour le même échantillon est une correction de la source. **Aucune empreinte de la valeur n'est gardée en clair** : un poids se retrouverait par essais.
- **Retirer** une observation efface sa valeur et laisse la ligne comme repère : un renvoi ne la ramène pas. Action `health.observation.remove` (zone santé, connexion récente, interdite aux agents), audit sans valeur.
- **Valeur du jour** : pour les nouvelles sortes, elle est **calculée à la lecture** depuis les observations (`dailyValues`) et n'est écrite nulle part : pas de seconde vérité. Pour le **poids**, `health_metrics` suit désormais les pesées gardées (dernière du jour ; plus aucune pesée gardée ce jour-là : plus de valeur). Les huit autres mesures d'origine ne changent pas ; la priorité de Garmin (VFC de la nuit, Body Battery) non plus.
- **Unités** : une unité inconnue pour une sorte écarte le point, compté dans « ignoré ». Une fraction (`0,18`) n'est pas prise pour un pourcentage. Une tension sans ses deux chiffres n'est pas gardée à moitié. Un jour sans heure ne devient pas une observation.
- **Événement** `health.observations_received` (nombre et sortes) : distinct de `health.metrics_received` pour ne pas réveiller la forme du jour sur une pesée. La composition corporelle n'entre dans aucun score de récupération.
- **Ce qui n'est pas gardé se dit** : par envoi, le nom de la mesure, la raison et un nombre (jamais une valeur), chiffrés (`health:receipt:<id>:ignored`) parce que le nom d'une mesure dit ce qu'Alex suit ; lus dans la zone santé seulement.
- **Anciennes valeurs** : rien n'est recopié de `health_metrics` vers les observations ; aucune heure ni aucun appareil n'est inventé pour elles.

## Conséquences

- Un nouvel appareil qui écrit dans Apple Santé est suivi sans migration : une sorte nouvelle est une entrée du catalogue et un nom de Health Auto Export.
- Les noms non vus dans un envoi réel sont à confirmer avec le premier export d'Alex ; un nom différent serait compté « ignoré », rien de faux ne serait écrit.
- Avec le réglage « données agrégées par jour » de Health Auto Export, deux pesées d'un jour arrivent en une moyenne : pour les garder séparées, l'automatisation des mesures de balance doit envoyer les données non agrégées (runbook).
- Les proches n'ont aucun droit sur la table (aucun accord au rôle `sylas_member`). La sauvegarde de la base la couvre comme les autres tables.
- **Saisie à la main** (action `health.observation.add`, source `manual`) : mêmes bornes que pour un envoi, heure à venir refusée, aucune provenance à nommer. L'IMC ne se saisit pas (il se calcule).
- **Withings par son API : écarté** pour l'instant (décision d'Alex du 24 décembre 2026) : une balance Withings passerait par Apple Santé ; à revoir seulement si des mesures manquent par ce chemin.
- À faire ensuite (lots B et C) : import de fichier, priorité par sorte entre deux sources, répartition par membre, fréquence cardiaque, centre des appareils, historique de Maison, rapports.

## Alternatives écartées

- **Plusieurs lignes par jour dans `health_metrics`** : casse la contrainte « une valeur par jour » sur laquelle reposent les tuiles, les habitudes, la forme du jour et la priorité de Garmin.
- **Recopier toutes les mesures en observations et tout projeter** : réécrit un flux qui marche (sommeil par nuit, sommes de pas) sans bénéfice immédiat, avec un risque de double compte.
- **Une empreinte de la valeur pour repérer les doublons** : fuite d'une donnée de santé de faible entropie.
- **Écrire la valeur du jour des nouvelles sortes dans `health_metrics`** : une seconde vérité à tenir à jour à chaque retrait.
