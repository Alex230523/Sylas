# 2026-12-27 — D — Aujourd'hui : les blocs dans l'ordre de la maquette

Demande d'Alex : la page Aujourd'hui était devenue désordonnée (deux longues colonnes de six cartes chacune, de
hauteurs différentes). On remet la disposition de la maquette Givre (« Main »), sans toucher à l'intérieur des cartes.

## Ce qui change

Seulement la place des cartes (`src/app/(owner)/page.tsx`) et deux règles de `globals.css` :

1. En-tête, filtres, bloc du moment et capture rapide : inchangés.
2. Deux colonnes, deux tiers / un tiers (au lieu de trois / deux) : « Le fil de la journée » à gauche ; à droite
   « À savoir », « Habitudes du jour », puis les cartes courtes du jour (prises, trains, remarque de SYLAS).
3. En pleine largeur, dans l'ordre de la maquette : « À traiter », « Tâches », « Santé et sport », « Les 7 prochains
   jours », « Finances », « Projets », « Hall of Fame ».
4. Ce que la maquette ne montrait pas (« À valider », « Notifications », « Questions sur tes contacts ») : deux par
   ligne (`.today-boxes`), après le sport ; une carte seule sur sa ligne prend toute la largeur.

## Pas changé

Le contenu de chaque carte, les ajouts faits depuis la maquette, le menu, les couleurs. Sur téléphone, les cartes
se suivent dans le même ordre, en une colonne.
