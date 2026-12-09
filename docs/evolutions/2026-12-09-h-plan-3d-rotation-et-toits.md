# 2026-12-09 — H — Plan 3D : une pièce tourne avec son bâtiment, vrais toits

Module : [Homestead](../cahier-des-charges/homestead.md). Corrige deux limites du [lot 10](../lots/LOT-10.md).

## Périmètre

Tourner un bâtiment laissait ses pièces (et leurs meubles) à leur place et à leur angle : elles sortaient des murs. Une pièce ajoutée à un bâtiment tourné partait droite. Et les toits étaient des volumes pleins : un prisme dont les pignons étaient en tuiles, une pyramide écrasée pour un toit à quatre pans.

## Ce qui a changé

- **Cœur** (`plan-geometry.ts`) : `rotateAround` (une partie tournée autour d'un point, centre et angle) et `placeInParent` (une partie posée dans le repère d'un parent tourné), au centimètre près.
- **Données** (`updatePart`) : tourner un bâtiment fait tourner ses pièces et leurs meubles autour de son centre ; tourner une pièce, ses meubles. Revenir à l'angle de départ remet tout en place.
- **Interface** : « + pièce » et « Ajouter un meuble » posent la nouvelle partie dans le repère de son parent, donc tournée avec lui.
- **Toits** (`roofShape`, dessinés par `scene.ts`) :
  - deux pans avec de vrais pignons, dans le plan des murs et de leur couleur ;
  - quatre pans avec un faîtage le long du grand côté (une pyramide sur un carré) ;
  - appentis avec ses murs hauts et bas ;
  - le pan passe par le haut des murs et le débord (40 cm) descend dessous ; les pans se voient des deux côtés.
- Plats, végétalisés et pyramide du kiosque : inchangés. Aucune migration.

## Tests

- Unitaires (`homestead-roofs.test.ts`) : rotation (centre, angle, tour complet), pièce restée dans son bâtiment tourné, pièce neuve dans un bâtiment tourné ; pour chaque toit, faces tournées vers l'extérieur, pans vers le ciel, faîtage d'un toit à quatre pans, pignons d'un toit à deux pans.
- Intégration (`homestead-plan.integration.ts`) : un bâtiment tourné emporte sa pièce et son meuble ; une pièce tournée seule emporte son meuble ; revenir remet tout en place.
- Bout en bout (`lot-10.spec.ts`) : le plan 3D s'ouvre et se dessine comme avant.
