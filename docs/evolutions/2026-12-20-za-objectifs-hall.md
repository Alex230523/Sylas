# 2026-12-20 — ZA — Objectifs datés et Hall of Fame (plan unique, étape 43)

Un objectif sportif a maintenant sa fiche (`/sport/objectifs/[id]`, reliée depuis Sport, Progrès, Course et le Hall of Fame) : l'épreuve, le jour, la distance, la cible et son allure, le compte à rebours, des étapes atteintes seules par une sortie assez longue ou cochées à la main, et la progression (étapes, plus longue sortie). Il se modifie, s'abandonne et se reprend. Une course se confirme le jour même ou après, avec le temps officiel ou celui de la séance trouvée, même sans séance.

Le Hall of Fame n'inscrit plus un objectif d'office : l'option est désactivée par défaut, et une course n'y entre qu'avec un temps confirmé. Une seule inscription par résultat, quel que soit le chemin (confirmation, règle, rattrapage) ; les médailles et les trophées déjà gagnés ne changent pas. L'ADR 0031 le note.

Migration `202612201939_objectifs_hall` (colonnes sur `sport_goals`, table `sport_goal_steps`, option cochée pour les objectifs déjà au Hall of Fame). Part de `main` ; indépendante de l'étape 42 (#167). Détail : [PLAN-UNIQUE.md](../PLAN-UNIQUE.md), étape 43.
