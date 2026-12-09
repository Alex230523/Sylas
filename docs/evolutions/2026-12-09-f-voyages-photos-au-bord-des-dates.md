# 2026-12-09 — F — Voyages : photos au bord des dates

Module : [Voyages](../cahier-des-charges/voyages.md). Décision d'origine : [ADR 0030](../decisions/0030-voyages-immich-et-carte.md) (inchangée).

## Périmètre

Les photos d'Immich se rangent dans un voyage par le jour local de la prise de vue. Une photo de la veille du départ ou du lendemain du retour était écartée sans rien dire : vol de nuit, fuseau, ou date de retour saisie un jour trop tôt. On ne les range pas d'office (la veille du départ, Alex photographie aussi sa vie de tous les jours) : SYLAS les compte et propose d'élargir les dates.

## Ce qui a changé

- **Cœur** (`src/domains/travel/photos.ts`) : la recherche dans Immich prend un jour de plus de chaque côté ; `edgePhotoCounts` compte les photos de la veille et du lendemain prises dans une **ville où le voyage a déjà des photos** (même ville, même pays ; sans ville, une photo ne compte pas). Le compte est enregistré à chaque lecture et remis à zéro quand les dates changent.
- **Données** : migration `0030_photos_au_bord_des_voyages` (`trips.edge_photos_before`, `trips.edge_photos_after`).
- **Interface** : dans le bloc Photos de la fiche du voyage, une note dit combien de photos attendent au bord des dates, avec « Commencer le voyage le … », « Finir le voyage le … » (et « Les deux »). Le clic élargit les dates et demande une relecture des photos.

## Tests

- Unitaires (`voyages.test.ts`) : fenêtre élargie ; veille et lendemain comptés dans une ville du voyage, pas à la maison, pas sans ville, pas deux jours après, pas une ville homonyme d'un autre pays.
- Intégration (`voyages.integration.ts`) : comptes enregistrés à la lecture, remis à zéro par un changement de dates, photos rangées à la lecture suivante.
- Bout en bout (`lot-06.spec.ts`) : la note s'affiche, passe axe, et « Finir le voyage le … » range la photo du lendemain.

## Reste à faire

- Une marge de plus d'un jour (long voyage en bateau, par exemple) : pas demandée pour l'instant.
