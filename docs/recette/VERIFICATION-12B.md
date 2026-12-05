# Recette du lot 12B — Objets dans les meubles et déménagement

## 1. Vérifié automatiquement (5 décembre 2026)

Sur la machine de développement (Node.js 22.23, PostgreSQL 18.6 embarqué, Chrome for Testing), branche `lot-12b-objets-demenagement` :

| Contrôle                                  | Commande                                              | Résultat                                                                                                                                                                                                            |
| ----------------------------------------- | ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Lint, mise en forme, types                | `npm run check`                                       | Aucune erreur                                                                                                                                                                                                       |
| Tests unitaires                           | `npm test`                                            | 35 fichiers, 392 tests réussis (12 nouveaux : `objects-moving.test.ts` — place d'un objet, formes des meubles et dessus, pré-tri qui garde les objets, chemins des catégories, cartons)                             |
| Tests d'intégration (PostgreSQL 18)       | `npm run test:integration`                            | 36 fichiers, 379 tests réussis (8 nouveaux : `objects-moving.integration.ts`)                                                                                                                                       |
| Construction de production                | `npm run build`                                       | Réussie ; une page (`/inventaire/demenagement`) et deux routes API (`/api/inventaire/categories`, `/api/inventaire/categories/[id]`) ajoutées                                                                       |
| Parcours de bout en bout + axe            | `npm run test:e2e`                                    | 77 tests réussis (6 nouveaux parcours du lot 12B) ; aucune violation WCAG 2.2 AA (objets et catégories, fiche d'un objet, plan de « Chez moi », table de près, déménagement, téléphone)                             |
| Données de démonstration                  | `npm run demo:seed`                                   | Une commode Louis XV (objet de l'inventaire) au salon et prévue au Homestead, une table de ferme au bureau, une pendule et un vase fragiles, un moulin à café, une affiche trop grande, une lampe sans place prévue |
| Écrans                                    | Captures grand écran et iPhone (`SYLAS_E2E_CAPTURES`) | La commode dans le plan, la commode de près, le déménagement, les catégories, le déménagement sur iPhone                                                                                                            |
| Dépendances                               | —                                                     | Aucune nouvelle dépendance                                                                                                                                                                                          |
| Intégration continue (pull request n° 44) | GitHub Actions                                        | Trois jobs verts (run 47560918843) : vérifications (lint, types, tests unitaires et d'intégration, migrations, construction), bout en bout (Playwright), images Docker avec sauvegarde et restauration              |

Ce que les tests prouvent notamment :

- **Catégories** :
  - les catégories du lot 8 sont là avec leur code, plus Antiquité et Utilitaire et leurs sous-catégories ;
  - un objet garde le code de son premier niveau et son chemin (« Antiquité › Horlogerie ») ; un code d'origine (import, wishlist) retrouve sa catégorie ;
  - filtrer par une catégorie prend ses sous-catégories ;
  - pas de troisième niveau, pas de doublon (casse comprise) ;
  - retirer une sous-catégorie fait remonter ses objets, retirer une catégorie les met dans « Autre », et « Autre » ne se retire pas ;
  - les événements ne disent aucun nom de catégorie.
- **Objets rangés** :
  - un objet se pose comme un livre, à un rang ; sa largeur compte dans la place prise (15 cm supposés sans mesures) ;
  - la vue d'un meuble, la face avant dans le plan et la fiche d'un objet disent où il est ;
  - le pré-tri, même en reprenant tout, ne déplace jamais un objet ; les livres se posent après lui, sans trou ;
  - le pré-tri ne range des livres que dans les bibliothèques.
- **Meubles** :
  - une table n'a que son dessus (toute la surface, 60 cm libres), ne se redécoupe pas, et garde la hauteur libre réglée quand on l'agrandit ;
  - une commode se découpe en étagères intérieures ; changer la forme reprend la découpe proposée ;
  - un meuble peut être un objet de l'inventaire, une fois par maison ; l'objet quitte alors les étagères et ne peut plus y être posé ;
  - une partie qui n'est pas un meuble n'a pas de forme.
- **Déménagement** :
  - un carton ne mélange jamais deux destinations, reçoit au plus ~70 cm de dos, et suit l'ordre d'arrivée (étagère, puis rang) ;
  - un objet fragile part seul ; un objet de plus de 50 cm voyage tel quel ;
  - un meuble qui est un objet est listé avec son départ et son arrivée ;
  - ce qui n'a pas de place prévue au Homestead est listé ; retirer une place prévue l'y fait apparaître.
- **Parcours** :
  - une sous-catégorie ajoutée, un objet fragile saisi avec ses mesures ;
  - l'objet rangé depuis sa fiche, chez moi puis au Homestead ;
  - une table ajoutée dans le plan de « Chez moi », reliée à un objet de l'inventaire, un objet posé sur son dessus ;
  - le plan de déménagement (carton « Fragile », objet tel quel, sans place, meubles) ;
  - sur téléphone, rien ne déborde ;
  - aucune violation WCAG 2.2 AA.

## Limites de cette vérification

- **La 3D** tourne en WebGL logiciel dans les tests ; la photo d'un objet sur sa face se vérifie à la main.
- **L'impression** des étiquettes se vérifie sur la vraie imprimante (deux étiquettes par ligne).

## 2. À vérifier par Alex (NAS, Mac, iPhone)

Prérequis : recette du lot 12 validée ; lot 12B déployé ([mise à jour sur le NAS](../lots/LOT-12B.md#mise-à-jour-sur-le-nas)).

### Catégories

- [ ] Inventaire › Objets › Catégories : la liste de départ convient ; ajouter une sous-catégorie, en renommer une, en retirer une (ses objets restent).
- [ ] Filtrer les objets par « Antiquité » : les sous-catégories sont comprises.

### Objets dans les meubles

- [ ] Sur la fiche d'un objet de valeur : sous-catégorie, mesures, « fragile ».
- [ ] Maison › Plan 3D : ajouter une commode et une table avec leur forme ; « C'est un objet de l'inventaire » sur un meuble de valeur.
- [ ] Ranger un objet depuis sa fiche ; ouvrir le meuble : l'objet est là, à sa largeur, avec sa photo.
- [ ] Pré-trier la bibliothèque : les objets ne bougent pas.

### Déménagement

- [ ] Prévoir au Homestead la place de quelques livres et objets.
- [ ] Inventaire › Déménagement : les cartons ont du sens (un meuble d'arrivée par carton, fragiles seuls).
- [ ] « Imprimer les étiquettes » : lisibles, deux par ligne, « Fragile » bien visible.

Recette validée par Alex le : \_\_\_\_\_\_\_\_
