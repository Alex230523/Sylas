# Santé : les mesures par membre (lot B)

- **Date** : 25 décembre 2026
- **Branche** : `claude/sante-mesures-par-membre`, partie de `main` à `ecc536d`
- **Demande d'Alex** : « Mesures par membre » (25 décembre 2026). Pas de décision nouvelle : la colonne `segment` existe depuis l'[ADR 0058](../decisions/0058-observations-de-sante.md). **Aucune migration.**

## Ce qui change

- **Import de fichier** : pour une colonne de graisse, de masse maigre ou de muscle, une liste « Partie du corps » (corps entier, bras gauche, bras droit, jambe gauche, jambe droite, tronc). Une même mesure peut donc avoir une colonne par membre. Un poids, une taille ou un IMC « du bras » sont refusés.
- **Santé › Mesures › Composition corporelle** : un tableau « Par membre » avec la dernière valeur de chaque mesure pour chaque membre et son jour. Une case sans valeur reste vide ; rien n'est déduit du corps entier ni de l'autre côté. Il suit la source qui fait foi ([ADR 0065](../decisions/0065-source-qui-fait-foi.md)).
- **Bornes** : une masse par membre est acceptée à partir de 200 g (un bras pèse quelques kilos) ; avant, elle aurait été écartée comme « hors bornes », les bornes étant celles du corps entier.
- La recherche de doublons de l'import tient compte du membre.
- Les courbes et les valeurs du jour restent celles du corps entier.

## Code

- `src/domains/health/catalog.ts` : `LIMBS`, `SEGMENT_LABELS`, `LIMB_KINDS`, `limbTable` (pur), bornes par membre dans `isValidValue` et `toCanonical`.
- `src/domains/health/file-import-format.ts`, `file-import.ts` : `segment` par colonne.
- `src/components/health/import-form.tsx`, `src/app/(owner)/sante/mesures/page.tsx`.

## Tests

- Unitaire : `tests/unit/sante-par-membre.test.ts` (4 : tableau, absence, import par membre et refus, bornes).
- Intégration : `tests/integration/sante-import.integration.ts` (trois colonnes dont deux membres, renvoi identique, poids du jour intact).
- Bout en bout : `tests/e2e/lot-05.spec.ts` (tableau par membre avec une valeur fictive, cases vides, accessibilité).

## Limites

- **Aucun fichier réel de balance n'a été vu** : les noms de colonnes d'un export Renpho ou autre ne sont pas reconnus tout seuls, Alex dit pour chaque colonne ce qu'elle contient.
- Pas de saisie à la main par membre, pas de silhouette, pas de courbe par membre.
- Apple Santé ne transporte pas de mesure par membre : seul l'import de fichier en apporte.
