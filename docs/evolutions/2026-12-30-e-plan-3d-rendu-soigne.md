# 30 décembre 2026 (e) — Plan 3D : un rendu soigné (ciel, matières, ombres de contact)

Demande d'Alex : « Tu as des idées pour améliorer la qualité du rendu 3D de la maison et du homestead ? », puis « commence à coder ». Quatre points retenus, ceux qui changent le plus l'image sans toucher aux plans ni aux données.

## Ce qui change

Le plan 3D du Homestead et celui de « Chez moi » (même scène) :

1. **Ombres de contact** (occlusion ambiante) : un léger assombrissement sous les débords de toit, au pied des murs, dans les angles. C'est ce qui donne du volume.
2. **Ciel et lumière** : un ciel en dégradé remplace le fond uni et éclaire les faces à l'ombre ; il suit le soleil (jour, soleil bas, nuit). Un réglage des tons « neutre » évite les blancs délavés sans changer les couleurs du plan.
3. **Ombres portées plus fines** : elles se cadrent sur ce qui est construit, plus sur tout le terrain : à taille de carte égale, elles sont bien plus nettes. Les moirés sur l'eau et la serre disparaissent.
4. **Matières** : tuiles en rangs sur les toits à pans, bardage en planches, pierre en assises, crépi, herbe nuancée, gravier, terre ; l'eau, le verre et les panneaux solaires reflètent le ciel. Tout est dessiné par le code : rien n'est téléchargé. Une matière nuance la couleur du plan, elle ne la remplace pas.

5. **Détails d'architecture** : encadrement de pierre en relief autour de chaque arcade, soubassement au pied des bâtiments, bandeau à chaque plancher, gouttières au bas des toits à deux et quatre pans avec une descente d'eau.
6. **Arbres** : un feuillage en plusieurs masses, un peu différent d'un arbre à l'autre (mais toujours le même pour un arbre donné) ; les cyprès en fuseau.

7. **« Sans toits » et vue d'un étage** : chaque pièce a de vrais murs, épais de 12 cm et coupés à 1,20 m, comme une maquette ouverte ; on voit son sol et ses meubles au lieu de les deviner à travers un volume translucide. L'enveloppe du bâtiment n'est plus qu'un contour et ne fait plus d'ombre sur les pièces.

Ces habillages ne viennent pas du plan : ils ne changent ni les cotes, ni les données, ni le rendu simple.

**Bouton « Rendu soigné »** dans la barre du plan, activé par défaut. Le couper rend le dessin d'avant (couleurs unies, fond uni), plus léger ; le choix se retient sur l'appareil.

## Pour rester léger

- La vue ne se redessine toujours que quand quelque chose bouge.
- Pendant un geste (rotation, zoom), si le dernier rendu complet a pris plus d'une image fluide (28 ms), les ombres de contact sont sautées le temps du geste et reviennent au relâchement.
- Les ombres de contact se calculent à demi-définition (elles sont floues par nature).
- Un navigateur sans carte graphique (rendu logiciel : machine virtuelle, bureau à distance) n'a pas les ombres de contact ; le ciel, les matières et les ombres portées restent. Sans cela, la suite de captures dépassait son délai.

## Technique

- `src/components/homestead/plan/look.ts` (ciel, tons, ombres de contact par une passe écrite ici : Three.js 0.188 n'en fournit plus pour WebGL ; aucune dépendance nouvelle) ; `details.ts` (encadrements, feuillages) ; `surfaces.ts` (matières dessinées, coordonnées de texture en mètres) ; `scene.ts` (matériaux physiques, cadrage des ombres, `setQuality`) ; `studio.tsx` (bouton).
- Three.js 0.188 a retiré `PCFSoftShadowMap` (il retombait déjà sur `PCFShadowMap`, avec un avertissement en console) : le type est maintenant demandé tel quel.
- Aucune dépendance nouvelle, aucune migration.

## Limites connues

- Les fantômes (« Aujourd'hui, le reste en fantôme »), les vues de réseau et la sélection gardent des couleurs unies : c'est voulu, la matière brouillerait la lecture.
- Pas de fenêtres aux étages : le plan n'en contient pas, et en inventer donnerait une fausse image de la maison. Pas de portes non plus dans les murs des pièces, pour la même raison.
- Le toit en pyramide d'un kiosque reste uni (un cône n'a pas de coordonnées de texture en mètres).
- La bibliothèque 3D de l'inventaire (autre scène) n'est pas concernée.
- Mesuré seulement dans un navigateur sans carte graphique (rendu logiciel), où reconstruire et redessiner la scène de démonstration coûte environ deux fois le rendu simple, et quatre fois avec les ombres de contact forcées. **Pas encore mesuré sur l'iPhone ni le Mac d'Alex** : le bouton est là pour ça.

## Vérifié

- Unitaires : `tests/unit/plan-rendu.test.ts` (ciel selon le soleil, matières à l'échelle sur un mur et sur un pan de toit, silhouette stable des arbres, encadrement d'arcade).
- Bout en bout : `tests/e2e/lot-10.spec.ts`, « plan 3D : le rendu soigné… ».
- À l'œil : captures avant/après de la même scène.
