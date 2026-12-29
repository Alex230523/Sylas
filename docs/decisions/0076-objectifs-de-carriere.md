# 0076 — Objectifs › Carrière : un cadre par projet et un cadre « Mon emploi »

- **Date** : 2026-12-29
- **Statut** : Acceptée (demande d'Alex du 29 décembre 2026 : « objectif carrière avec un cadre par projet (2 par 2) » ; cadres : « mes projets de SYLAS, mon emploi »)
- **Lot** : hors lot, suite des ADR [0074](0074-objectifs-reunis.md) et [0075](0075-apprendre.md)

## Contexte

Les projets de SYLAS (Tâches › Projets) portent des tâches, pas d'objectif : rien ne dit ce qu'Alex vise pour chacun, ni pour son emploi.

## Décision

- **Un objectif de carrière est un élément `career_goal`** avec une ligne `career_goals`, rattaché à un **cadre** : un projet existant de SYLAS, ou « Mon emploi ».
- **L'écran montre les cadres deux par deux.** « Mon emploi » est toujours là. Un projet n'a un cadre que s'il a un objectif : le premier objectif d'un projet ouvre son cadre (un formulaire « Un autre projet » propose les projets en cours qui n'en ont pas). Pas de cadre vide pour chaque projet.
- **Un cadre de projet rappelle les tâches du projet** (ouvertes, faites) et renvoie à sa page. Rien n'est recopié.
- **La mesure est facultative et se tient à la main** : une cible, une unité, « où j'en suis ». Sans mesure, un objectif n'a ni pourcentage ni rythme ; il est seulement « échéance passée » après sa date.
- **États** : en cours, atteint (daté une fois, effacé si rouvert), abandonné.
- **Le cadre ne change pas après coup.** Un projet archivé ou supprimé laisse ses objectifs dans un cadre « Sans projet ».
- **Dans l'aperçu** : chaque objectif est une carte « Carrière », avec le nom de son cadre.
- **Écritures par des actions** `objectives.career.create`, `.update`, `.remove`, sur validation pour une IA. **Événement** `objective.career_changed` : l'action et le cadre (projet ou emploi), jamais un titre, un nom de projet ni un chiffre.

## Conséquences

- Un objectif de carrière n'est pas mesuré depuis les données d'un projet (tâches faites, chiffre d'affaires) : SYLAS ne sait pas lesquelles comptent. Ce lien pourra venir avec le pilotage.
- « Mon emploi » est un seul cadre, sans nom d'employeur : il suit Alex d'un poste à l'autre.
- La table n'est pas accordée au rôle des proches.

## Alternatives écartées

- **Un cadre par projet, objectifs ou non** : une page de cadres vides dès que les projets sont nombreux.
- **Une colonne « objectif » sur les projets** : un seul objectif par projet, et rien pour l'emploi.
- **Réutiliser les objectifs de l'année** : ils sont annuels et mesurés depuis d'autres modules.
