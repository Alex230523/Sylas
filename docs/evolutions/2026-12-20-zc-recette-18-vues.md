# 2026-12-20 — ZC — Recette finale des 18 vues (plan unique, étape 45)

Les six grandes vues et les douze fenêtres comparées aux maquettes « Version 2 » et « Version 3 », à 1440 et 390 px, sur la démonstration : `tests/e2e/recette.spec.ts` mesure chaque vue (régions et leur ordre, débordement, axe, graphes) et chaque fenêtre (ouverture, fermeture, lien direct après actualisation). Matrice : [docs/recette/RECETTE-PLAN-UNIQUE.md](../recette/RECETTE-PLAN-UNIQUE.md).

Cinq écarts démontrés et corrigés : deux tableaux défilants inaccessibles au clavier sur téléphone (Finances, Habitudes), deux repères mal alignés sur Prêt (collision de classes CSS), la prévision des Finances absente sans explication quand le budget est coupé (et le texte d'Aujourd'hui inexact), une fenêtre gérée ailleurs bloquée sur « Chargement… ». Safari et Chrome réels restent à vérifier par Alex. Sans migration. À fusionner après #168 et #169.
