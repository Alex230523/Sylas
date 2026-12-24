# 2026-12-25 — B — Homestead : l'aperçu du plan sur la vue d'ensemble

Fonction nouvelle des maquettes, validée par Alex le 24 décembre (page « À valider » du canevas, planche Homestead).

## Ce qui change pour Alex

- Un bloc **Plan 3D** sur la vue d'ensemble du Homestead : le terrain **vu du ciel**, avec l'emprise de chaque
  partie posée dessus (teinte par famille : bâtiments, végétal, eau, énergie) et le tracé des réseaux, dans leurs
  couleurs et leurs traits du plan.
- Un clic sur le dessin ouvre le plan en volume. Dessous, un lien par calque — **Électricité**, **Eau**,
  **Chaleur** — ouvre le plan sur ce réseau, avec le nombre de tracés.
- Tant que rien n'est posé sur le terrain, le bloc propose de dessiner le plan.

## Choix

- **Un dessin à plat, pas une vue 3D miniature.** Le plan en volume est un atelier lourd (WebGL, chargé à la
  demande) : l'afficher en petit sur la vue d'ensemble aurait ralenti la page et n'aurait pas marché sans script.
  L'aperçu est un SVG calculé par le serveur.
- Les pièces et les meubles à l'intérieur d'un bâtiment ne sont pas dessinés (on ne les voit pas du ciel).
- « Sans toits », montré dans la maquette, est un réglage de l'atelier 3D sans adresse propre : pas de lien ici.
- Le dessin est décrit en une phrase pour un lecteur d'écran (parties posées, réseaux tracés).

## Technique

- `src/domains/homestead/plan-preview.ts` (pur) : `planPreview`.
- `src/components/homestead/plan-preview.tsx` (composant serveur), `src/app/(owner)/homestead/page.tsx` (trois
  lectures de plus : terrain, parties, tracés), `.plan-preview*` dans `src/app/globals.css`.
- Aucune migration, aucune dépendance.

## Tests

- Unitaires : `tests/unit/homestead-plan-preview.test.ts`.
- Bout en bout : `tests/e2e/homestead-apercu.spec.ts` (projet `homestead-apercu`).
