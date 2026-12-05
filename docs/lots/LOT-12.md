# Lot 12 — Bibliothèque en 3D

- **Branche** : `lot-12-bibliotheque-3d`
- **Livré le** : 5 décembre 2026, pour recette (première partie : les livres)
- **Modules** : Inventaire (lot 8), Maison (lot 9), plan 3D (lot 10)
- **Demande d'Alex** : relier les livres à la Maison et au Homestead pour que chaque livre ait son emplacement dans un meuble, pré-trier, et avoir une digitalisation 3D de la bibliothèque ; la même chose pour l'inventaire, avec des catégories (art, antiquité, utilitaire…).
- **Choix d'Alex au cadrage** :
  - **les deux maisons**, chacune avec son second plan 3D ;
  - meuble › étagère › rang ;
  - **dos réalistes** ;
  - **pré-tri par genre**, genre lu dans Open Library puis Claude, validé par Alex ;
  - meubles en centimètres ;
  - **objets rangés comme les livres** ;
  - **catégories à deux niveaux** ;
  - trois façons de ranger (scanner une étagère, glisser en 3D, SYLAS propose) ;
  - **plan de déménagement**.
- **Découpage** : deux pull requests. Celle-ci couvre les livres (« Chez moi », meubles, étagères, places, 3D, pré-tri, genres). La suivante (**12B**) couvrira les objets dans les meubles, les catégories à deux niveaux et le plan de déménagement.

## Périmètre livré

| Fonction                                                                                                   | Où dans le code                                                                                            | Où dans l'interface                                                |
| ---------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| « Chez moi » : le logement d'aujourd'hui dans l'atelier du plan 3D (sans relief, réseaux ni planification) | `site` des parties, `getSiteTerrain`, `loadPlanView(db, "home")` (`plan.ts`, `plan-view.ts`), `PlanStudio` | Maison › Plan 3D                                                   |
| Meubles posés dans une pièce, découpés en étagères à vraies mesures (cm)                                   | `furniture.ts` (`writeLayout`, `setShelfLayout`, `updateShelf`), `shelfCells` (`library-format.ts`)        | Plan 3D › Modifier › pièce › « Ajouter un meuble », « Redécouper » |
| La place de chaque livre dans chaque maison (meuble, étagère, rang)                                        | `library.ts` (`placeItem`, `unplaceItem`, `placesOf`)                                                      | Bibliothèque, meuble de près, fiche d'un livre                     |
| Un meuble de près en 3D : dos des livres (couleur, épaisseur, hauteur, titre), clic et glisser             | `src/components/inventory/shelf-scene.ts`, `bookcase.tsx`                                                  | Inventaire › Bibliothèque › un meuble                              |
| La même chose en liste : déplacer vers une étagère et un rang, retirer, genre et hauteur d'une étagère     | `bookcase.tsx`                                                                                             | Sous la vue 3D                                                     |
| Les meubles dans le plan 3D (face avant avec les dos), fenêtre « Rangement »                               | `scene.ts` (`buildFurniture`), `panes.tsx` (`Storage`), `furnitureFronts`                                  | Plan 3D (Homestead et Chez moi)                                    |
| « Je range une étagère » : scanner de gauche à droite, chaque livre au bout                                | `scanToShelf` (`library.ts`), `/api/inventaire/rangement/scan`                                             | Meuble de près                                                     |
| Pré-tri par genre : aperçu, puis application                                                               | `proposeShelving` (`library-format.ts`), `shelvingProposal`, `applyShelving`                               | Bibliothèque › « Pré-trier par genre »                             |
| Genre proposé (Open Library, sinon Claude sur le titre et l'auteur), validé par Alex                       | `src/automations/book-genres.ts`, `src/ai/prompts/book-genre.ts`, `genres.ts`                              | Bibliothèque › « Genres proposés » ; fiche d'un livre              |
| Reliure et mesures d'un livre, couleur du dos tirée de la couverture                                       | `bookDimensions`, `saveSpineColors`, `useSpineColors` (`bookcase.tsx`)                                     | Fiche d'un livre                                                   |

## Décisions prises dans ce lot

- [ADR 0039](../decisions/0039-bibliotheque-3d.md) :
  - une table de parties pour deux maisons ;
  - un meuble est une partie, ses étagères ont de vraies mesures ;
  - un placement par livre et par maison ;
  - la couleur des dos est calculée dans le navigateur ;
  - le genre vient d'Open Library, sinon de Claude (titre et auteurs seulement), et Alex le valide ;
  - le pré-tri se voit avant de s'appliquer.

## Modèle de données

- **0028_bibliotheque_3d** :
  - `homestead_parts` gagne `site` et la sorte `furniture` ;
  - nouvelles tables `home_plan`, `furniture_shelves` et `placements` ;
  - `books` gagne genre, proposition, sujets, reliure, mesures et couleur du dos ;
  - la fenêtre « storage » du plan.
- Nouveaux événements : `inventory.shelves_changed`, `inventory.placement_changed`, `inventory.genre_proposed` et `inventory.genre_set`. `homestead.part_changed` dit aussi la maison.
- Une règle au centre d'automatisations (46 au total) : « Genre des livres ». Elle se déclenche à chaque livre ajouté ou importé, et toutes les 15 minutes. Usage de l'IA : « genres » (Haiku).

Détail : [ARCHITECTURE.md](../ARCHITECTURE.md#modèle-de-données-lot-12), [src/domains/inventory/README.md](../../src/domains/inventory/README.md), [src/domains/homestead/README.md](../../src/domains/homestead/README.md).

## Nouvelles dépendances

Aucune. La 3D réutilise Three.js (lot 10) ; la couleur des dos est calculée par le navigateur.

## Mise à jour sur le NAS

Dans le dossier `deploy/` du NAS, après la fusion et `git pull` : `docker compose build` puis `docker compose up -d` (migration 0028). Ensuite, dans SYLAS :

1. **Maison › Plan 3D** : passer en mode « Modifier le plan ». Régler la taille du logement (« Taille du logement »), poser le logement, ajouter ses pièces, puis dans chaque pièce « Ajouter un meuble » ; régler ses mesures et sa découpe.
2. **Inventaire › Bibliothèque** : valider les genres proposés (la règle « Genre des livres » les prépare en quelques heures pour une grande bibliothèque), puis « Proposer un rangement » et l'appliquer, ou ranger étagère par étagère au scanner.
3. Même chose pour le Homestead (Homestead › Plan 3D) pour prévoir la place de chaque livre.

## Ce qui n'est pas dans cette partie

- **Les objets** dans les meubles, les **catégories à deux niveaux** modifiables, le **plan de déménagement** carton par carton : [lot 12B](LOT-12B.md).
- **Des étagères de largeurs différentes** dans un même meuble : la découpe est régulière ; la hauteur d'une étagère se change à part.
- **Lire la couleur des dos sur le serveur** : pas de décodage d'image sur le NAS (voir l'ADR).

## Limites connues

- Les sujets d'Open Library sont souvent en anglais et parfois vagues : Claude prend le relais, et Alex valide de toute façon.
- L'épaisseur estimée d'après les pages peut se tromper de quelques millimètres par livre (papier épais, beaux livres) ; la mesure saisie l'emporte.
- Glisser un livre en 3D demande une souris ou un doigt précis ; au clavier, la liste fait la même chose.
- Redimensionner un meuble remet ses étagères à hauteur égale.

## Recette

Liste complète : [VERIFICATION-12.md](../recette/VERIFICATION-12.md).
