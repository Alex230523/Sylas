# Sport : la page Treks — une couleur par trek, une année à la fois, l'import d'un tracé

- **Date** : 31 décembre 2026
- **Branche** : `claude/sport-treks-carte`, partie de `main` à `ca1d9ef8`
- **Demande d'Alex** : dernier écran de la refonte des écrans Sport (maquette du 30/12 : « tous tes treks superposés », une couleur par trek, « Importer un tracé »).

## Ce qui existait déjà

La page Treks avait ses totaux, la carte de toutes les traces (survol, clic), la liste, les étapes et les nuits d'un trek de plusieurs jours. Ce lot ne refait rien de cela.

## Ce qui change

- **Une couleur par trek** sur la carte, rappelée par une pastille devant son nom dans la liste (huit teintes, puis on recommence). La couleur ne dit rien seule : la bulle de la carte nomme toujours la trace.
- **Une année à la fois** : des onglets « Toutes · 2026 · 2025… » (`?annee=`), dès qu'il y a des treks sur deux années ; les totaux, la carte et la liste suivent.
- **Kilomètres par jour de marche**, à côté de la distance.
- **Bouton « Importer un tracé »**, vers l'import de fichiers (GPX, TCX, FIT), où l'on choisit « Randonnée ».

## Ce qui n'est pas fait

- « Préparer un trek », « À préparer », « Listes de sac » et le suivi de l'entraînement avant un trek, qui sont dans la maquette : ce sont des fonctions nouvelles (un trek à venir, un sac, des objets), pas un habillage. À décider par Alex : les faire ici, ou s'appuyer sur la préparation des voyages (#360) et l'inventaire.
- « Le plus haut » (altitude maximale) dans les totaux.

## Comment c'est fait

- Aucune migration, aucune écriture. `trekYears`, `averageDayKm` (`src/domains/sport/treks.ts`) ; `TrekMap` lit la couleur de chaque trace ; `treks-view.tsx`, page `sport/treks`.

## Tests

- Unitaires : `tests/unit/treks.test.ts` (2 cas de plus).
- Bout en bout : `tests/e2e/lot-05.spec.ts`, parcours « Treks : deux étapes… ».
