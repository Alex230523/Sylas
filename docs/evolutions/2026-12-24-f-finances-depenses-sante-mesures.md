# 2026-12-24 — F — Finances : dépenses du mois en vue rapide ; Santé : six mesures en tête

Deux fonctions des maquettes validées par Alex le 24 décembre (page « À valider » : Finances 1 et Santé 1).
Dans les deux cas, le calcul et le composant existaient déjà ailleurs dans SYLAS : ce lot les met là où la
maquette les montre.

## Ce qui change pour Alex

- **Finances, vue rapide** : un bloc « Dépenses de décembre » sous les entrées et sorties. Les cinq plus grosses
  catégories du mois, en barres, avec le dépassement quand une catégorie est 15 % au-dessus de sa moyenne des trois
  derniers mois. Les pourcentages et le total restent ceux de toutes les dépenses ; une ligne dit combien de
  catégories restent à voir dans l'onglet « Catégories », qui ne change pas.
- **Santé, tableau de bord** : la page s'ouvre sur « Mesures de la semaine », les six tuiles à courbe déjà vues sur
  Aujourd'hui (VO2 max, sommeil, fréquence au repos, variabilité, pas, poids), avec un lien vers toutes les mesures.

## Écart avec la maquette

La maquette montrait « Body Battery » parmi les six tuiles de Santé. SYLAS ne reçoit pas cette mesure (elle vient
de Garmin, pas d'Apple Santé) : la sixième tuile est « Pas par jour », comme sur Aujourd'hui.

## Sécurité

La page Santé entière est derrière la reconfirmation : fermée, le serveur renvoie l'écran de reconfirmation et
aucune mesure n'est lue ni envoyée. Le test vérifie que « Mesures de la semaine » n'est pas dans le HTML fermé.

## Technique

- `src/components/finances/forecast-lists.tsx` : `CategoryBreakdown` accepte `limit`.
- `src/app/(owner)/finances/page.tsx` : panneau `#depenses` dans la vue rapide.
- `src/app/(owner)/sante/page.tsx` : `HealthGrid` avec les mêmes séries qu'Aujourd'hui.
- Aucune migration, aucune dépendance, aucun style nouveau.

## Tests

- `tests/e2e/lot-14b.spec.ts` (plan 26) : le bloc des dépenses dans la vue rapide, cinq barres au plus.
- `tests/e2e/lot-03.spec.ts` : rien dans le HTML zone fermée ; six tuiles zone ouverte ; accessibilité.
