# Atlas — le sport dans les statistiques et dans « Mon année » (25/12/2026)

Suite de [le sport pendant un voyage](2026-12-25-g-atlas-sport-et-sources.md). Branche `claude/voyages-budget-monnaie` (même pull request que le budget dans une autre monnaie : les deux lots touchent les mêmes fichiers de statistiques et de bilan).

## Ce qui change

- **Voyages › Statistiques**, « Sport en voyage » : nombre de séances, jours, durée, distance, dénivelé, pour la période choisie ; voyage par voyage en ouvrant le chiffre. Marqué **estimation**.
- **Voyages › Mon année**, séquence Parcours : une ligne « Sport pendant les voyages : … » et, sur chaque voyage, son sport. Elle apparaît seulement s'il y a des séances. Elle suit aussi dans la vidéo du bilan, qui reprend les lignes affichées.

## Règles

- Mêmes séances que sur la fiche d'un voyage : faites entre son premier et son dernier jour (heure de Bruxelles), sans dépasser aujourd'hui ; séances écartées, prévues ou retirées laissées de côté.
- **Estimation, pas un fait** : le rapprochement se fait par les dates, pas par le lieu. La méthode l'écrit.
- Une séance faite pendant deux voyages qui se chevauchent compte dans chacun, mais **une seule fois** dans un total.
- **Module Sport éteint : rien n'est lu**, et le chiffre dit pourquoi il est indisponible.
- **Jamais dans la version partageable** du bilan, comme le budget.
- Les statistiques et le bilan ne reçoivent que des nombres : ni titre de séance, ni trace, ni donnée de santé. Rien ne va à l'assistant.

## Comment

- `src/domains/travel/sport-totals.ts` (pur, lu aussi par le navigateur) : total sans double compte, phrase de résumé.
- `trip-sources.ts` : `allTripsSport`, une seule lecture pour tous les voyages.
- Pas de migration, d'action, de route ni de dépendance.

## Ce que ce lot ne fait pas

- Rapprochement par le lieu ; répartition par sport ; records en voyage.
- Le sport dans l'export et dans les réponses de l'assistant.
