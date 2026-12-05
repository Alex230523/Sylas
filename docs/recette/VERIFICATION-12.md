# Recette du lot 12 — Bibliothèque en 3D (les livres)

## 1. Vérifié automatiquement (5 décembre 2026)

Sur la machine de développement (Node.js 22.23, PostgreSQL 18.6 embarqué, Chrome for Testing), branche `lot-12-bibliotheque-3d` :

| Contrôle                                  | Commande                                              | Résultat                                                                                                                                                                                                                         |
| ----------------------------------------- | ----------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Lint, mise en forme, types                | `npm run check`                                       | Aucune erreur                                                                                                                                                                                                                    |
| Tests unitaires                           | `npm test`                                            | 34 fichiers, 380 tests réussis (18 nouveaux : genres d'après les sujets, Claude et son schéma, mesures d'un livre, découpe d'un meuble, place prise, rangs, pré-tri par genre)                                                   |
| Tests d'intégration (PostgreSQL 18)       | `npm run test:integration`                            | 35 fichiers, 371 tests réussis (9 nouveaux : `library.integration.ts`)                                                                                                                                                           |
| Construction de production                | `npm run build`                                       | Réussie ; trois pages (`/maison/plan`, `/inventaire/bibliotheque`, un meuble) et neuf routes API ajoutées                                                                                                                        |
| Parcours de bout en bout + axe            | `npm run test:e2e`                                    | 72 tests réussis (5 nouveaux parcours du lot 12) ; aucune violation WCAG 2.2 AA (bibliothèque, meuble, plan de « Chez moi », fiche d'un livre, téléphone)                                                                        |
| Données de démonstration                  | `npm run demo:seed`                                   | « Chez moi » (un appartement, un salon, un bureau, deux meubles), une salle de lecture et sa grande bibliothèque au Homestead, quatorze livres de genres variés dont deux propositions à valider, pré-trié dans les deux maisons |
| Écrans                                    | Captures grand écran et iPhone (`SYLAS_E2E_CAPTURES`) | Bibliothèque des deux maisons, un meuble de près (3D et liste), le plan de « Chez moi » avec la fenêtre « Rangement », la bibliothèque sur iPhone                                                                                |
| Dépendances                               | —                                                     | Aucune nouvelle dépendance                                                                                                                                                                                                       |
| Intégration continue (pull request n° 43) | GitHub Actions                                        | Trois jobs verts (run 47550777740) : vérifications (lint, types, tests unitaires et d'intégration, migrations, construction), bout en bout (Playwright), images Docker avec sauvegarde et restauration                           |

Ce que les tests prouvent notamment :

- **Deux maisons** :
  - « Chez moi » a ses parties, sans espace du lot 7, et ne se mélange pas au Homestead (liste, vue du plan, réseaux refusés) ;
  - un meuble va dans une pièce de sa maison, et naît découpé en étagères à ses mesures ;
  - retirer la pièce retire ses meubles, et les remettre retrouve les livres à leur place.
- **Étagères** :
  - la découpe déduit les planches de 2 cm ;
  - redécouper garde les cases qui restent et dit combien de livres ont perdu leur place ;
  - agrandir le meuble garde la découpe et ses livres ;
  - la place prise, ce qui déborde et les livres trop hauts sont comptés.
- **Ranger** :
  - poser, insérer à un rang, déplacer et retirer : les voisins se resserrent, sans trou ;
  - la place prévue au Homestead est indépendante de celle d'aujourd'hui ;
  - une envie ne se range pas ;
  - scanner une étagère pose chaque livre au bout, un livre inconnu est ajouté depuis Open Library (simulé), et un ISBN inconnu est signalé ;
  - les événements ne disent ni titre ni nom de meuble.
- **Pré-tri** :
  - un genre va sur son étagère, par nom d'auteur ;
  - les autres genres prennent les étagères libres suivantes, qui reçoivent leur nom ;
  - un genre qui déborde continue sur l'étagère suivante ;
  - un livre trop haut passe à une étagère plus haute, ou reste « à ranger » avec sa raison ;
  - les livres déjà rangés peuvent rester en place ;
  - l'aperçu n'écrit rien, et l'application pose les mêmes places.
- **Genres** :
  - les sujets d'Open Library donnent un genre net, ou rien quand c'est flou ;
  - Claude ne reçoit que le titre et les auteurs, entre balises, et ne choisit que dans la liste ;
  - sans clé, les livres attendent ;
  - Alex valide ou corrige, et un genre choisi à la main n'est jamais remplacé.
- **Dos** :
  - la couleur n'est posée qu'une fois, et seulement pour un livre qui a une couverture ;
  - une couverture changée l'efface ;
  - un livre sans couverture garde une teinte stable tirée de son titre.
- **Parcours** :
  - « Chez moi » sans réseaux ni soleil : un logement posé dans la vue, une pièce, un meuble redécoupé en 2 × 4 ;
  - la fenêtre « Rangement » du meuble ;
  - un livre rangé d'un menu, un genre proposé puis validé ;
  - le pré-tri vu puis appliqué (le livre déjà rangé ne bouge pas) ;
  - le meuble de près : la vue 3D et la liste, un livre déplacé à un rang, une étagère qui reçoit un genre, un livre scanné posé au bout ;
  - la fiche du livre qui dit où il est dans chaque maison ;
  - sur téléphone, rien ne déborde ;
  - aucune violation WCAG 2.2 AA.

## Limites de cette vérification

- **La 3D** tourne en WebGL logiciel dans les tests ; le glisser à la souris est vérifié à la main (la liste couvre le même geste au clavier).
- **Open Library** est simulé ; les sujets réels se vérifient sur la bibliothèque d'Alex.
- **La couleur des dos** se calcule dans le vrai navigateur à partir des vraies couvertures (les livres de démonstration n'en ont pas).

## 2. À vérifier par Alex (NAS, Mac, iPhone)

Prérequis : recettes des lots 00 à 11 validées ; lot 12 déployé ([mise à jour sur le NAS](../lots/LOT-12.md#mise-à-jour-sur-le-nas)) ; worker en marche ; clé Claude réglée.

### Chez moi

- [ ] Maison › Plan 3D : régler la taille du logement, poser le logement, ses pièces (et ses étages si besoin).
- [ ] Dans une pièce, « Ajouter un meuble » ; mettre ses vraies mesures (largeur, profondeur, hauteur) et sa découpe (colonnes, étagères).
- [ ] « Sans toits » : le meuble se voit dans la pièce, sa face avant montre ses livres une fois rangés.

### Ranger

- [ ] Inventaire › Bibliothèque : les genres proposés arrivent (quelques heures pour une grande bibliothèque) ; en corriger un, valider le reste.
- [ ] Marquer une étagère d'un genre, puis « Proposer un rangement » : l'aperçu ressemble à ce que tu ferais ; « Appliquer ».
- [ ] Ouvrir un meuble : les dos ont la couleur des couvertures ; glisser un livre sur une autre étagère ; en déplacer un au clavier.
- [ ] « Je range une étagère » : scanner une vraie étagère de gauche à droite à l'iPhone ; l'ordre à l'écran est celui du meuble.
- [ ] Une étagère qui déborde est signalée ; un beau livre plus haut que l'étagère aussi (changer sa reliure ou la hauteur de l'étagère).
- [ ] La fiche d'un livre dit où il est, chez toi et au Homestead.

### Homestead

- [ ] Homestead › Plan 3D : poser un meuble dans la bibliothèque, puis pré-trier la bibliothèque du Homestead.

### Sécurité

- [ ] Réglages › Automatisations : « Genre des livres » annonce Claude (usage « genres ») et Open Library (ISBN seul).
- [ ] Réglages › IA › journal : les demandes de genre ne contiennent que le titre et les auteurs.

Recette validée par Alex le : \_\_\_\_\_\_\_\_
