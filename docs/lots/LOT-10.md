# Lot 10 — Plan 3D du Homestead

- **Branche** : `lot-10-homestead-3d` (partie de `style-clair-et-calme` : la pull request se fusionne **après** la n° 40)
- **Livré le** : 4 décembre 2026, pour recette
- **Module** : Homestead (lot 7), nouvel écran « Plan 3D »
- **Demande d'Alex** : un plan 3D personnalisable du homestead — maison principale découpée en pièces, annexe, bibliothèque, pièces extérieures (cloître, cour, kiosque), potager en 3D — où un clic sur une partie ouvre des fenêtres sur les côtés (automatisations, consommation et production, actions…), avec de quoi ajouter, enlever, déplacer et planifier une partie (étapes et budget). Inspiré de sa page Notion « Projet Homestead ». Maquettes validées le 3 décembre.
- **Choix d'Alex au cadrage** : vraie 3D libre ; fenêtres flottantes, toutes ouvertes, place retenue ; terrain rectangulaire puis vrais contours ; plusieurs niveaux ; iPhone en consultation ; style méditerranéen doux ; pièces extérieures avec leur consommation ; points d'eau et rigoles ; relief modelable ; curseur du soleil ; vues Eau, Électricité, Chaleur, Déchets avec bilan à gauche et détail pièce par pièce ; entretien au calendrier et sur capteur ; chauffage à comparer.

## Périmètre livré

| Fonction                                                                                                | Où dans le code                                                                              | Où dans l'interface                      |
| ------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- | ---------------------------------------- |
| Vue 3D libre : terrain, relief, bâtiments, toits, arcades, cloître, kiosque, arbres, eau, panneaux      | `src/components/homestead/plan/scene.ts` (Three.js, chargé à part)                           | Homestead › Plan 3D                      |
| Moments du projet (aujourd'hui, jusqu'à une phase, tout), « Sans toits », niveau regardé, soleil        | `studio.tsx`, `partDisplay` (`plan-calc.ts`), `sun.ts`                                       | Barre d'outils et bandeau sous la vue    |
| Fenêtres flottantes d'une partie : toutes ouvertes, déplaçables (souris, doigt, clavier), place retenue | `panes.tsx`, `savePanes` (`plan.ts`), `/api/homestead/plan/parties/[id]/fenetres`            | Clic sur une partie, ou « Ouvrir »       |
| Aperçu, Énergie, Eau, Entretien et automatisations, Actions (Home Assistant), À faire, Budget, Plantes  | `panes.tsx`, `loadPlanView` (`plan-view.ts`)                                                 | Fenêtres                                 |
| Poser, déplacer, régler, retirer et remettre une partie ; 23 sortes ; espace relié ou créé              | `plan.ts`, `edit-panel.tsx`, `/api/homestead/plan/parties`                                   | « Modifier le plan » (ordinateur)        |
| Niveaux d'un bâtiment (étage, sous-sol) et pièces par niveau                                            | `addLevel`, `removeLevel`, `updateLevel` (`plan.ts`)                                         | « Modifier le plan » › Niveaux           |
| Planifier une partie : état, phase, budget, dépenses (espace du lot 7), étapes types                    | `createPart`, `addStandardSteps` (`plan.ts`)                                                 | Fenêtres « À faire » et « Budget »       |
| Terrain : dimensions, vrais contours, position, nord, annonce reliée ; relief au pinceau                | `updateTerrain`, `saveRelief` (`plan.ts`), `brush` (`plan-geometry.ts`)                      | « Modifier le plan » › Terrain et Relief |
| Réseaux : lignes tracées, flux estimés (ou mesurés), bilans, détail pièce par pièce, légende écrite     | `plan-networks.ts`, `networkTotals`, `breakdownByPart` (`plan-calc.ts`), `network-panel.tsx` | Vues Eau, Électricité, Chaleur, Déchets  |
| Pente des rigoles : ce qui remonte est signalé                                                          | `rigoleSlope` (`plan-geometry.ts`)                                                           | Vue Eau                                  |
| Chauffage : options comparées sur dix ans, besoin estimé ou saisi                                       | `compareHeatOptions`, `estimateHeatNeed` (`plan-calc.ts`)                                    | Vue Chaleur                              |
| Entretien au calendrier ou sur capteur : tâche, notification ou geste vérifié de Home Assistant         | `maintenance.ts`, `src/automations/homestead-maintenance.ts`                                 | Fenêtre « Entretien », Automatisations   |

## Décisions prises dans ce lot

- [ADR 0037](../decisions/0037-plan-3d-du-homestead.md) — Three.js chargé par la seule page du plan ; plan en mètres dans PostgreSQL ; une partie se planifie par l'espace du lot 7 (rien n'est recopié) ; retirer = archiver ; réseaux estimés par jour, puis mesurés par un capteur ; relief en grille de 2 m ; chauffage comparé sur dix ans ; entretien qui agit au passage hors limites, gestes vérifiés comme un clic d'Alex.

## Modèle de données

- **0026_homestead_plan** : `homestead_plan` (une ligne), `homestead_parts`, `homestead_levels`, `homestead_lines`, `homestead_flows`, `homestead_maintenance`, `homestead_heat_options`, `homestead_windows`.
- Nouveaux événements : `homestead.plan_changed`, `homestead.part_changed`, `homestead.line_changed`, `homestead.flow_changed`, `homestead.maintenance_changed`, `homestead.maintenance_due`, `homestead.heat_option_changed`.
- Nouvelles actions d'audit : `homestead.part_removed`, `homestead.maintenance_removed`.
- Une règle au centre d'automatisations (44 au total) : « Entretien du Homestead » (chaque matin à 7 h 40 et à chaque relecture de Home Assistant). Elle ne demande rien à Claude ; elle n'agit que selon les conditions qu'Alex a posées.

Détail par table : [ARCHITECTURE.md](../ARCHITECTURE.md#modèle-de-données-lot-10), [src/domains/homestead/README.md](../../src/domains/homestead/README.md).

## Nouvelles dépendances

- `three` 0.187.0 (MIT) : le moteur 3D du navigateur. Téléchargé seulement par la page du plan (import dynamique). Raison : une vraie 3D libre, demandée par Alex ; écrire un moteur WebGL soi-même serait plus long et moins sûr.
- `@types/three` 0.187.0 (MIT, développement) : les types.

## Mise à jour sur le NAS

Dans le dossier `deploy/` du NAS, après la fusion (n° 40 d'abord) et `git pull` : `docker compose build` puis `docker compose up -d` (migration 0026). Rien d'autre : le plan démarre vide (terrain de 64 × 44 m), à remplir depuis l'ordinateur.

## Ce qui n'est volontairement pas dans ce lot

- **Plans d'architecte** (murs intérieurs, portes, fenêtres cotées) : le plan est une maquette de volumes.
- **Import d'un fichier 3D** (SketchUp, glTF) : pas demandé ; à voir si un architecte fournit un modèle.
- **Modifier le plan sur iPhone** : consultation seulement, comme convenu.
- **Bilans au mois ou à l'année** : les estimations sont par jour ; l'historique des capteurs reste dans Home Assistant.

## Limites connues

- Les arcades sont génériques. ~~Les toits sont génériques ; une pièce ne tourne pas avec un bâtiment tourné.~~ Corrigé le 9 décembre 2026 ([évolution](../evolutions/2026-12-09-h-plan-3d-rotation-et-toits.md)).
- Le besoin de chaleur estimé (60 kWh/m²/an) suppose une maison bien isolée : à remplacer par le chiffre de l'architecte.
- Le pinceau du relief touche toute la grille d'un coup : un très grand terrain (plus de 40 000 points) est refusé.
- La page demande WebGL ; un navigateur sans WebGL ne montre que la liste des parties.

## Recette

Liste complète : [VERIFICATION-10.md](../recette/VERIFICATION-10.md).
