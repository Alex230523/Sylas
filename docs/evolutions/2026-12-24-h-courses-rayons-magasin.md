# 2026-12-24 — H — Courses : rayons, mode magasin, souvent achetés

Fonctions nouvelles des maquettes, validées par Alex le 24 décembre (page « À valider » du canevas, planche Courses,
numéros 1, 2 et 3).

## Ce qui change pour Alex

- **Rayons** : les articles à acheter sont rangés par rayon, dans l'ordre du magasin (fruits et légumes,
  boulangerie, frais, viande et poisson, épicerie, surgelés, boissons, hygiène et pharmacie, maison, autres).
  SYLAS devine le rayon d'après le nom ; le champ « Rayon » du formulaire permet de le choisir à l'ajout.
- **Mode magasin** (bouton en haut de la page, `/courses?magasin=1`) : la même liste en grand, une ligne par
  article à cocher du pouce, un compteur « 3 sur 12 dans le panier », et l'écran qui reste allumé quand le
  navigateur le permet. Ni formulaire ni bouton « Retirer ».
- **Souvent achetés** : les articles cochés au moins deux fois, qui ne sont pas déjà sur la liste. Un clic les y
  remet, dans le rayon où ils étaient.

## Choix

- Le rayon deviné n'est pas écrit en base : améliorer la liste de mots range mieux les articles déjà là. Seul un
  rayon choisi à la main est enregistré. Un rachat posé par la règle de stock va dans « Hygiène et pharmacie ».
- La devinette est une liste de mots dans le code (`shopping-aisles.ts`), pas une IA : rien ne sort de SYLAS.
- « Souvent achetés » a besoin d'une mémoire, puisque « Vider ce qui est coché » efface les lignes : la table
  `shopping_history` compte chaque article coché (une ligne décochée en retire un). Elle démarre vide : la
  section apparaît quand un article a été coché deux fois. Les rachats de la règle de stock n'y entrent pas (leur
  nom vient de la santé).
- « Dans le panier » ne montre que ce qui a été coché dans les douze dernières heures.

## Technique

- Migration `202612241528_courses_rayons.sql` : colonne `shopping_list_items.aisle` (nullable), table
  `shopping_history`. **À appliquer au prochain déploiement, par Alex.**
- `src/domains/health/shopping-aisles.ts` (pur) : `AISLES`, `guessAisle`, `shoppingKey`, `groupByAisle`.
- `src/domains/health/shopping.ts` : `aisle` et `inBasket` sur un article, `listFrequentShopping`, mémoire tenue
  dans `setShoppingDone` (même transaction). L'action `health.shopping.add` accepte `aisle`.
- `src/components/health/shopping-list.tsx`, `src/app/(owner)/courses/page.tsx`, `src/app/globals.css`
  (`.aisle`, `.shopping[data-store]`, `.shop-progress`, `.frequent-list`).
- Aucune dépendance.

## Tests

- Unitaires : `tests/unit/shopping-aisles.test.ts`.
- Intégration : `tests/integration/sante.integration.ts` (rayon deviné ou choisi, mémoire des achats).
- Bout en bout : `tests/e2e/courses.spec.ts` (projet `courses`) : rayons, ajout avec rayon, souvent achetés, mode
  magasin sur téléphone, accessibilité.

## Reste

- Changer le rayon d'un article déjà sur la liste (aujourd'hui : le retirer et le rajouter avec le bon rayon).
- De la maquette, non codé ici car pas dans les trois nouveautés validées : « Prochaines courses », « Du potager
  cette semaine », « Copier la liste ».
