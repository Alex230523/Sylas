# Atlas — capitales, Méditerranée, dépenses et photos dans les statistiques (25/12/2026)

Suite de l'atlas ([lots 1 à 9](2026-12-24-e-atlas-pin-traveler.md)). Branche `claude/atlas-statistiques-suite`. Les quatre chiffres étaient affichés « indisponible : pas encore calculé » dans Voyages › Statistiques.

## Ce qui change

| Chiffre             | Comment il est calculé                                                                                          | Nature     |
| ------------------- | --------------------------------------------------------------------------------------------------------------- | ---------- |
| Capitales visitées  | Lieux visités dont le **nom** est celui de la capitale de leur pays (sans accents ni majuscules), sur 197 États | estimation |
| Pays méditerranéens | Pays visités parmi les 22 États riverains                                                                       | exact      |
| Dépensé en voyage   | Dépenses **rattachées** aux voyages dans Finances, total et moyenne par jour (départ et retour compris)         | exact      |
| Photos de voyage    | Nombre de photos qu'Immich a rattachées aux voyages, et favorites                                               | exact      |

Chaque chiffre s'ouvre sur sa méthode et sur les éléments qui le composent, comme les autres. Tous suivent la période choisie.

## Ce que chaque chiffre ne dit pas

- **Capitales** : reconnues au nom seulement. Un lieu nommé autrement que sa ville (un quartier, un monument) n'est pas compté ; une ville homonyme d'une capitale, dans le même pays, le serait à tort. Un pays à plusieurs capitales (Afrique du Sud, Bolivie) compte une fois. Les territoires n'ont pas de ligne.
- **Méditerranée** : le pays est visité, pas forcément sa côte. Gibraltar et les bases britanniques de Chypre ne sont pas comptés ; la Palestine l'est.
- **Dépenses** : seulement celles qu'Alex a rattachées à un voyage. Un voyage sans dépense rattachée n'entre ni dans le total ni dans la moyenne, et la méthode dit combien sont dans ce cas. ~~Deux monnaies ne s'additionnent pas : seuls les voyages en euros font le total.~~ Corrigé le 25/12 ([note](2026-12-25-h-voyages-budget-autre-monnaie.md)) : les dépenses viennent du compte, elles sont toujours en euros et s'additionnent toutes ; seul le budget peut être dans une autre monnaie. Module Finances éteint : rien n'est lu. Le libellé d'une dépense ne sort jamais.
- **Photos** : SYLAS ne lit que leur nombre. Sans Immich, « indisponible ».

L'assistant (outil « voyages », résumé) rend aussi les capitales et les pays méditerranéens.

## Comment

- `src/domains/travel/capitals.ts` : les deux référentiels. `names.ts` : la comparaison de noms, sortie de `pin-traveler.ts` pour rester lisible par le navigateur.
- `src/domains/travel/stats.ts` : les quatre chiffres, purs ; les dépenses et les photos arrivent par `extras`. `stats-store.ts` les lit en base.
- Pas de migration, pas de dépendance.

## Tests

- Unitaires `tests/unit/atlas-stats-suite.test.ts` (11) : référentiels (197 États, tous des codes connus, aucun État membre oublié ; 22 riverains) ; capitale reconnue sans accents ni majuscules ; pas reconnue dans un autre pays, pour un quartier, un lieu à confirmer ou un souhait ; période ; dépenses (total, moyenne, voyage sans dépense, deux monnaies, Finances éteint) ; photos.
- Intégration `tests/integration/atlas-stats-suite.integration.ts` (5) : une vraie dépense rattachée, une non rattachée, des photos, Finances éteint.
- Bout en bout : les chiffres sur la page Statistiques.

## Limites

- Les deux référentiels ont été écrits à la main, sans source téléchargée : une capitale mal orthographiée ne serait pas reconnue. Les 197 codes et l'absence d'État oublié sont vérifiés par test ; l'orthographe de chaque nom ne l'est pas.
- Pas de budget « prévu contre dépensé » en chiffre : le prévu est seulement rappelé voyage par voyage.
