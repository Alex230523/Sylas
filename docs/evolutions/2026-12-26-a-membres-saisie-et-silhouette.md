# Santé : saisie à la main par membre et silhouette (lot B, suite)

- **Date** : 26 décembre 2026
- **Branche** : `claude/sante-membres-saisie-silhouette`, partie de `main` à `c85e3df`
- **Demande d'Alex** : « Mesures par membre » (25 décembre 2026) ; suite de la fiche `2026-12-25-j-mesures-par-membre.md`, qui laissait ces deux points. **Aucune migration, aucune décision nouvelle.**

## Ce qui change

- **Saisir une mesure** : pour la graisse ou la masse maigre, une liste « Partie du corps » (corps entier par défaut). Les bornes sont celles d'un membre (une masse dès 200 g). Un poids « du bras » est refusé.
- **Composition corporelle › Par membre** : une **silhouette schématique** par mesure, cinq zones (deux bras, deux jambes, tronc) avec la dernière valeur de chacune. Vue de face, chaque zone porte son nom. Aucune couleur ne code une valeur. La description de l'image redit toutes les valeurs ; le tableau reste la lecture complète, avec les jours.
- Rendue par le serveur, sans script ; rien n'est dessiné sans valeur réelle.

## Code

- `src/domains/health/observations.ts` : `segment` dans la saisie à la main.
- `src/components/health/observation-form.tsx`, `src/components/health/limb-figure.tsx` (nouveau), `src/app/globals.css` (`.limb-*`).
- `src/app/(owner)/sante/mesures/page.tsx`.

## Tests

- Intégration : `tests/integration/sante-observations.integration.ts` (saisie par membre gardée, bornes, refus).
- Bout en bout : `tests/e2e/lot-05.spec.ts` (silhouette décrite, champ « Partie du corps » selon la mesure, accessibilité).

## Limites

- La silhouette est un schéma, pas un dessin anatomique, et ne montre qu'une valeur par zone.
- Pas de courbe par membre.
