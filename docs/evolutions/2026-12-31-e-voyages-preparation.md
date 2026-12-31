# 31 décembre 2026 (e) — Voyages : la barre de préparation et « à préparer »

Maquette « À valider · Voyages » (deux nouveautés), mise en pause le 25/12 et relancée par Alex le 31/12 (« les 4 »).

## Ce qui change

1. **Chaque voyage en cours ou à venir montre où en est sa préparation** : une barre et « 7 / 12 prêts », d'après les lignes de sa checklist (une ligne annulée ne compte pas). La photo de couverture du voyage s'affiche en bandeau quand il en a une.
2. **Bloc « … · à préparer »** : pour le prochain départ, ce qui reste à faire, la plus proche échéance d'abord (« avant le 10 janv. », « Demain », « En retard »), huit lignes au plus, et un lien vers la checklist du voyage.

## Écart avec la maquette

- La maquette montre une illustration par voyage. SYLAS n'a que la photo de couverture choisie parmi les photos d'Immich : sans Immich branché, ou avant le voyage, il n'y a pas d'image, donc pas de bandeau. Rien n'est inventé à la place.
- Pas de ligne « Billets d'avion · rangés dans Documents » : le bloc liste la checklist, pas les billets (ils sont sur la page du voyage).

## Technique

`tripsPreparation` (`src/domains/travel/trips.ts`, une requête pour tous les voyages affichés), page `src/app/(owner)/voyages/page.tsx`, classe `.trip-line-cover`. Ni migration ni dépendance.

## Vérifié

- Intégration : `tests/integration/hall-of-fame.integration.ts`. Bout en bout : `tests/e2e/lot-06.spec.ts`.
