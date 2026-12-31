# Sport : la page Treks — couleurs, années, import d'un tracé, et le prochain trek préparé dans Voyages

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

## Préparer un trek : dans Voyages (décision d'Alex du 31/12)

À la question « où construire la préparation d'un trek ? », Alex a choisi Voyages : un trek à venir est un voyage, pas un objet de Sport. Pas de doublon.

- **« Le plus haut »** à côté du dénivelé : l'altitude maximale des traces affichées (de l'année choisie). Elle est lue sur la trace chiffrée entière, pas sur la trace allégée de la carte ; un trek sans trace ou sans altitude ne compte pas, et rien ne s'affiche si aucune trace n'en porte.
- **Un voyage peut être un trek** : une case « C'est un trek » à la création et dans « Modifier le voyage ».
- **Liste de sac** : pour un trek, la checklist type reçoit huit lignes « Sac : … » (couchage, chaussures, pluie, eau, nourriture, frontale, premiers secours, tracé hors ligne). Ce sont des tâches comme les autres : on en retire, on en ajoute, on les coche. Rejouer la checklist ne double rien.
- **Sport › Treks, « Prochain trek »** : le voyage marqué « trek » en cours ou à venir le plus proche — dates, compte à rebours, préparation (lignes de la checklist faites), sac (lignes « Sac » faites, et ce qui reste), entraînement (sorties longues des huit dernières semaines : randonnée d'au moins 10 km, course d'au moins 12 km), et un lien vers sa checklist dans Voyages. Sport ne garde rien : il lit.

## Ce qui n'est pas fait

- Une liste de sac reliée à l'inventaire (des objets, leur poids) : la liste est faite de tâches.

## Comment c'est fait

- `trekYears`, `averageDayKm` (`src/domains/sport/treks.ts`) ; `TrekMap` lit la couleur de chaque trace ; `treks-view.tsx`, page `sport/treks`.
- Migration `202612311948_voyages_trek` : colonne `trips.trek` (faux par défaut). `tripInputSchema` et `tripPatchSchema` portent `trek` ; `addChecklist` ajoute `TREK_PACK_TEMPLATE` (`src/domains/travel/format.ts`) ; `src/domains/sport/next-trek.ts` (`nextTrek`, `trekTraining`). Les écritures passent par les actions existantes `travel.trip.create` et `travel.trip.update`, qui émettent déjà leur événement.

## Tests

- Unitaires : `tests/unit/treks.test.ts` (4 cas de plus).
- Intégration : `tests/integration/sport-prochain-trek.integration.ts` (5).
- Bout en bout : `tests/e2e/lot-05.spec.ts`, parcours « Treks : deux étapes… ».
