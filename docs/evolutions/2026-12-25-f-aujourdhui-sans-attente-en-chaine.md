# 2026-12-25 — F — Aujourd'hui : les lectures partent ensemble, la météo ne retient plus la page

Troisième suite de l'audit de vitesse du 25/12/2026. Rien ne change à l'écran.

## Ce qui change

- **`src/app/(owner)/page.tsx`** : les lectures qui ne dépendent que des modules actifs partent toutes en même temps,
  juste après la première vague, et chaque résultat est attendu là où il sert. Avant, une vingtaine de vagues
  s'attendaient l'une l'autre. Les deux lectures qui dépendent d'une autre (documents à renouveler, budgets
  dépassés, historique des indicateurs) s'enchaînent sur elle sans retenir le reste.
- **Météo** (`fetchWeather`, option `staleWhileRefresh`, pour la page seulement) : une météo de moins de trois
  heures s'affiche tout de suite et se rafraîchit en arrière-plan. Avant, toutes les trente minutes (et cinq minutes
  après un échec), l'affichage d'Aujourd'hui attendait Open-Meteo, jusqu'à 3 s. Le briefing et l'assistant
  attendent toujours une valeur fraîche.
- **Pool web : 20 connexions** au lieu de 10 (`src/server/runtime.ts`), recommandé par l'audit du 20/12 : la page
  demande maintenant ses lectures d'un coup.

## Mesuré

Temps serveur d'Aujourd'hui, données de démonstration, médiane de 20 lectures : **93 ms → 86 ms** (deux mesures :
84 et 88). Le gain est faible sur une base locale, où une vague ne coûte presque rien ; il grandit avec le temps
d'un aller-retour vers la base. Le gain net est ailleurs : plus d'attente de la météo.

Ce qui reste du temps d'Aujourd'hui est du calcul et de l'affichage (116 lectures, 174 Ko de HTML), pas de
l'attente : le découper en blocs (`Suspense`) a été mesuré le 25/12 et retarde l'affichage (note D).

## Tests

- Unitaire (`assistant-hub`) : valeur périmée rendue sans attendre, une seule lecture de rafraîchissement, valeur
  fraîche attendue sans l'option, attente au-delà de trois heures.
- Aujourd'hui est couverte par les parcours existants (`lot-14b`, `recette`, `givre-*`) : suite complète.
