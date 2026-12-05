# Lot 12B — Objets dans les meubles et déménagement

- **Branche** : `lot-12b-objets-demenagement`
- **Livré le** : 5 décembre 2026, pour recette (seconde partie du [lot 12](LOT-12.md))
- **Modules** : Inventaire (lot 8), Maison (lot 9), plan 3D (lots 10 et 12)
- **Demande d'Alex** : faire pour l'inventaire ce que le lot 12 a fait pour les livres ; diviser l'inventaire en catégories (art, antiquité, utilitaire…).
- **Choix d'Alex au cadrage** (rappel du lot 12) :
  - **objets rangés comme les livres** ;
  - **catégories à deux niveaux**, modifiables ;
  - **plan de déménagement** carton par carton.
- **La suite** : 12C (bandes dessinées : séries et tomes, scénariste et dessinateur, catalogue de la BnF, rayon à part) et 12D (meubles détaillés : scan 3D à l'iPhone, photo → modèle proposé par Claude).

## Périmètre livré

| Fonction                                                                                                            | Où dans le code                                                                                         | Où dans l'interface                                                             |
| ------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| Catégories à deux niveaux : ajouter, renommer, ordonner, retirer (sans perdre d'objet)                              | `categories.ts`, `/api/inventaire/categories`, `category-manager.tsx`                                   | Inventaire › Objets › « Catégories »                                            |
| Un objet a sa catégorie (menu groupé), ses mesures et la case « fragile » ; filtre par catégorie                    | `objects.ts` (`resolveCategory`, filtre `categoryId`), `ObjectForm`, `CategorySelect` (`forms.tsx`)     | Inventaire › Objets, fiche d'un objet, Pour l'assurance                         |
| Un objet se range comme un livre (sa largeur compte), depuis sa fiche ou la bibliothèque                            | `library.ts` (`itemsOnShelves`, `assertShelvable`, `placesOf`), `objectFootprint` (`library-format.ts`) | Fiche d'un objet › « Emplacements » ; Bibliothèque › « Objets à ranger »        |
| Les objets dans la vue 3D d'un meuble (une boîte à leurs mesures, leur photo en façade)                             | `shelf-scene.ts`, `bookcase.tsx`                                                                        | Un meuble de près                                                               |
| Le pré-tri ne déplace jamais un objet ; il ne range des livres que dans les bibliothèques                           | `proposeShelving` (`fixed`), `shelvingProposal`, `applyShelving`                                        | Bibliothèque › « Pré-trier par genre »                                          |
| Forme d'un meuble : bibliothèque, commode, table, siège, lit ; un dessus pour poser des objets                      | `FURNITURE_STYLES` (`plan-format.ts`), `defaultLayout`, `writeLayout`, `surfaceCell`, `scene.ts`        | Plan 3D › Modifier › pièce › « Forme du meuble » ; meuble choisi › « Forme »    |
| Un meuble qui est un objet de l'inventaire (une fois chez moi, une fois au Homestead)                               | `object_id` des parties, `linkFurnitureObject` (`plan.ts`), `furnitureOfObject`                         | Plan 3D › meuble choisi › « C'est un objet de l'inventaire » ; fiche de l'objet |
| Plan de déménagement : cartons par trajet, ordre d'arrivée, fragiles seuls, objets trop grands, meubles, sans place | `moving-format.ts` (`movingPlan`), `movingPlanView` (`library.ts`)                                      | Inventaire › Déménagement (étiquettes imprimables)                              |

## Décisions prises dans ce lot

- [ADR 0040](../decisions/0040-objets-meubles-demenagement.md) :
  - les catégories passent en table (deux niveaux), les codes du lot 8 restent ;
  - un objet se range comme un livre, et le pré-tri ne le déplace jamais ;
  - un meuble a une forme, et peut être un objet de l'inventaire, une fois par maison ;
  - le déménagement se calcule (rien n'est écrit) : un carton par trajet, ~70 cm de dos, fragiles seuls.

## Modèle de données

- **0029_objets_et_demenagement** :
  - nouvelle table `object_categories` (deux niveaux, déclencheur) avec les 16 catégories de premier niveau et 20 sous-catégories de départ ;
  - `inventory_objects` gagne `category_id`, `width_cm`, `height_cm`, `depth_cm`, `fragile` ; les codes « antiquite » et « utilitaire » s'ajoutent ;
  - `homestead_parts` gagne `furniture_style` (les meubles existants deviennent des bibliothèques) et `object_id` (unique par maison).
- Nouvel événement : `inventory.categories_changed` (action et niveau, sans nom).

Détail : [ARCHITECTURE.md](../ARCHITECTURE.md#modèle-de-données-lot-12b), [src/domains/inventory/README.md](../../src/domains/inventory/README.md).

## Corrigé au passage

- **Plan 3D** : les propriétés d'un meuble (nom, mesures, notes) ne s'enregistraient pas (« Saisie invalide. ») : le formulaire envoyait une matière vide, champ qu'un meuble n'affiche pas. Le parcours du lot 12B l'a trouvé.

## Nouvelles dépendances

Aucune.

## Mise à jour sur le NAS

Dans le dossier `deploy/` du NAS, après la fusion et `git pull` : `docker compose build` puis `docker compose up -d` (migration 0029). Ensuite, dans SYLAS :

1. **Inventaire › Objets › Catégories** : relire la liste de départ, ajouter les sous-catégories qui manquent, retirer celles qui ne servent pas.
2. Sur la fiche des objets de valeur : choisir la sous-catégorie, saisir les mesures, cocher « fragile ».
3. **Maison › Plan 3D** (puis Homestead) : ajouter les commodes, tables et lits avec leur forme ; pour un meuble de valeur, « C'est un objet de l'inventaire ».
4. Ranger les objets (fiche d'un objet › « Emplacements », ou Bibliothèque › « Objets à ranger »), chez toi puis au Homestead.
5. **Inventaire › Déménagement** : relire les cartons, puis « Imprimer les étiquettes ».

## Ce qui n'est pas dans cette partie

- **Les bandes dessinées** (séries, tomes manquants, scénariste et dessinateur, BnF) : lot 12C.
- **Des meubles plus détaillés** (scan 3D à l'iPhone, modèle proposé d'après une photo) : lot 12D.
- **Le poids des cartons** : le plan compte les dos, pas les kilos.

## Limites connues

- Un objet sans mesures compte pour 15 cm de large et 20 cm de haut : le plan le dit « estimé ».
- Les étiquettes s'impriment depuis le navigateur ; la mise en page dépend de l'imprimante (deux étiquettes par ligne).
- Changer la forme d'un meuble reprend sa découpe proposée : ce qui était posé sur des cases qui disparaissent redevient « à ranger ».

## Recette

Liste complète : [VERIFICATION-12B.md](../recette/VERIFICATION-12B.md).
