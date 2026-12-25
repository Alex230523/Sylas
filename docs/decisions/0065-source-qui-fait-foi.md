# 0065 — Santé : la source qui fait foi pour la valeur d'un jour

- **Date** : 2026-12-25
- **Statut** : Acceptée (demande d'Alex du 25 décembre 2026 : « Source qui fait foi »)
- **Lot** : hors lot

## Contexte

Une même mesure peut arriver par plusieurs chemins le même jour : la balance par Apple Santé, une montre qui écrit aussi un poids, un fichier importé, une saisie. Jusqu'ici, la valeur du jour était la dernière reçue, toutes provenances confondues ([ADR 0058](0058-observations-de-sante.md)). Deux appareils ne mesurent pas pareil : mélanger leurs valeurs dans une courbe crée des variations qui n'existent pas.

## Décision

- **Alex désigne**, sur la fiche d'un appareil (Santé › Appareils), les mesures pour lesquelles cet appareil **fait foi**. La fiche doit avoir un « nom dans les mesures reçues » : c'est par ce nom que ses observations se reconnaissent, quel que soit le chemin (Apple Santé, fichier, Garmin). **Une seule fiche par mesure.**
- **Ce que cela change** : pour une mesure, un jour et un membre donnés, si la provenance désignée a mesuré ce jour-là, **seules ses observations comptent** pour la valeur du jour (courbes, comparaisons, rapport, poids du jour). Un jour où elle n'a rien envoyé garde les autres : la courbe n'est pas trouée.
- **Rien n'est effacé ni fusionné** : toutes les observations restent gardées et visibles dans « Observations à leur heure ».
- **Le poids du jour** (`health_metrics`, lu par les tuiles, les habitudes et le sport) suit la balance désignée, et **se recalcule** pour tous les jours quand la désignation change (fiche enregistrée, nom changé, fiche retirée).
- **Jamais une saisie à la main** : elle n'a pas d'appareil. **Pas de tension** : elle se lit prise par prise, sans valeur du jour.
- **Sans désignation, rien ne change.**
- La désignation est dans la fiche, donc **chiffrée** comme elle.

## Conséquences

- Changer de balance : désigner la nouvelle ; l'historique des jours où seule l'ancienne a mesuré reste tel quel.
- Lire les fiches (40 au plus, chiffrées) à chaque réception d'une pesée : négligeable.
- Les mesures du jour venues d'ailleurs que des observations (sommeil, VFC, pas…) gardent leur règle : Garmin devant Apple Santé pour la Body Battery et la VFC (`PREFERRED_SOURCE`).

## Alternatives écartées

- **Une priorité par source d'entrée** (Apple Santé avant fichier) : deux appareils arrivent souvent par la même source.
- **Moyenner les sources** : une valeur qu'aucun appareil n'a mesurée.
- **Effacer les observations des autres sources** : irréversible, et Alex peut changer d'avis.
