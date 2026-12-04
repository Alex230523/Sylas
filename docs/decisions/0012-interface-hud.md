# 0012 — Design system HUD sans bibliothèque d'interface

- **Date** : 2026-10-31
- **Statut** : Remplacée en partie par [0036](0036-theme-clair-et-calme.md) le 2026-12-03 (la direction visuelle ; le design maison sans bibliothèque, les polices locales et l'accessibilité tiennent toujours)
- **Lot** : 00

## Contexte

Direction choisie le 31 octobre 2026 : cockpit HUD, fond presque noir, un seul accent cyan, chiffres à chasse fixe, orbe SYLAS ; distinct de Powerchair Manager. L'interface doit rester simple à maintenir pendant des années.

## Décision

- Un design system maison : jetons et classes dans `src/app/globals.css`, composants dans `src/components/hud.tsx`, documentés dans [DESIGN.md](../DESIGN.md).
- **Aucune bibliothèque d'interface** (ni Tailwind, ni kit de composants) : CSS lisible, aucune dépendance qui vieillit, CSP stricte sans styles injectés par une librairie.
- Polices Inter et JetBrains Mono servies par SYLAS (`next/font/local`), sans CDN.
- Accessibilité WCAG 2.2 AA vérifiée par axe dans les tests de bout en bout.
- Grand écran d'abord (salle de contrôle), puis iPhone en une colonne.

## Conséquences

- Tout nouveau composant réutilise les jetons ; une couleur en dur dans un composant est une erreur de revue.
- Le thème clair pourra redéfinir les jetons sans toucher aux composants.

## Alternatives écartées

- Tailwind CSS : rapide, mais classes illisibles pour un relecteur et dépendance de build de plus.
- Kit de composants (shadcn, MUI…) : look générique, à contre-courant du HUD voulu.
