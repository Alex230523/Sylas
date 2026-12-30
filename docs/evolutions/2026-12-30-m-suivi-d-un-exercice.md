# 30/12/2026 (m) — Suivi d'un exercice, étoile dans la fiche d'une séance

Suite de la maquette des séances de salle validée par Alex (https://claude.ai/artifact/VjUWXVVaXJQKND5FoMdaoM, écran 4), après #345.

## Fait

- **Page de suivi d'un exercice** (`/sport/exercices/:id`, lecture `exerciseProgress` dans `src/domains/sport/exercise-progress.ts`) : le conseil pour la prochaine fois et sa raison, les charges de travail des huit dernières séances en barres (le conseil en pointillé), les dernières séances avec « réussi » ou « presque », et la règle écrite en clair avec le palier de l'exercice. La cible vient de la première séance type de la rotation qui contient l'exercice ; sans elle, l'historique seul, sans conseil.
- **Liens** : « Suivi » à côté de chaque exercice dans la fiche d'une séance ; le nom de l'exercice dans la bibliothèque.
- **Étoile dans la fiche d'une séance** et sur la page de suivi, en plus de la bibliothèque.
- Aucune migration, aucune écriture nouvelle : la page ne fait que lire.

## Testé

- Intégration `salle-performances` : séances, charge de travail, réussi ou presque, conseil, forme basse, exercice hors rotation, exercice sans charge, identifiant inconnu.
- Bout en bout `lot-5` : étoile depuis la séance, page de suivi (conseil, graphique lu par son texte, dernières séances, règle), accessibilité.

## Reste, de la maquette

- Superset entre deux exercices.
- Écran ordinateur à deux colonnes, avec toutes les séries sur une ligne.
- La même ligne repliée dans l'agenda.
