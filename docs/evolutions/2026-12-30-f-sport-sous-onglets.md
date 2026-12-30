# Sport : les sous-onglets d'Aperçu

- **Date** : 30 décembre 2026
- **Branche** : `claude/sport-sous-onglets`, partie de `main` à `5c07a532`
- **Demande d'Alex** : dans la maquette du 30/12, « Progrès sous-onglet d'Aperçu », puis « Plan et Matériel sous-ensemble Aperçu ». Deuxième lot de la refonte des écrans Sport.

## Ce qui change

- Les onglets du module sont les activités : Aperçu, Salle, Course, Calisthénie, Trek, Autres. **Matériel n'en est plus un.**
- Sous le titre des pages d'Aperçu, une rangée de sous-onglets : Vue d'ensemble, Plan, Conseils, Progrès, Objectifs, Matériel, Journal. « Objectifs » mène à Objectifs › Sport, où vivent les objectifs.
- Sur chacune de ces pages, l'onglet du module reste « Aperçu ».
- Aucune adresse ne change : `/sport/plan`, `/sport/progres`, `/sport/materiel`, `/sport/seances`, `/sport/conseils`.

## Comment c'est fait

- `src/components/sport/sub-tabs.tsx` : `SportOverviewTabs`, sur le composant commun `TabLinks` (une ligne qui défile sur téléphone).
- `src/components/shell/sitemap.ts` : Matériel retiré des onglets du module.

## Tests

- Bout en bout : `tests/e2e/lot-05.spec.ts` parcourt les sous-onglets, vérifie l'onglet courant des deux rangées, et axe.

## Reste de la refonte

Le gabarit commun (quatre chiffres par écran), les sous-onglets de Salle, Course et Trek, la fenêtre d'une sortie, le plan en semaine, l'analyse : lots suivants.
