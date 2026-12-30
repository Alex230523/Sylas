# 30/12/2026 (j) — Séance du jour sur une ligne, silhouette redessinée, étoile sur les exercices

Demande d'Alex : le bloc « Prochaine séance » de Sport prend trop de place ; les silhouettes sont à améliorer ; beaucoup d'exercices ont été ajoutés qu'il ne connaît pas, il veut mettre en avant ceux qu'il connaît. Maquette validée : https://claude.ai/artifact/VjUWXVVaXJQKND5FoMdaoM (cinq écrans).

Ce lot est le premier de la maquette. Il ne change aucune donnée existante.

## Fait

- **Sport › Aujourd'hui** : la séance prévue ou la prochaine tient sur une ligne (« Séance prévue : B1 · … · 5 exercices ») avec une flèche. La flèche ouvre le détail : pourquoi cette séance, muscles déjà travaillés, silhouette, exercices du modèle, texte de la séance, version allégée, lien « Modifier la séance » vers Salle › Rotation. Repliée par défaut. Une version allégée proposée se lit dans la ligne.
- **Silhouette** (`src/components/sport/muscle-map.tsx`) : corps aux épaules plus larges, muscles arrondis. Principaux pleins, secondaires en contour seul ; les hachures disparaissent. Le texte sous le dessin ne change pas.
- **Étoile** : colonne `sport_exercises.starred` (migration `202612301641_sport_exercices_etoile.sql`), action `sport.exercise.star` (`PUT /api/sport/exercices/:id/etoile`), bouton étoile dans la bibliothèque d'exercices. Les exercices à étoile viennent en premier dans la bibliothèque et dans les listes où l'on choisit un exercice (séance type, « Autre exercice » d'une séance), marqués « ★ ». L'ordre d'une séance type ne bouge pas. Un agent ne pose pas l'étoile seul : c'est Alex qui dit ce qu'il connaît.

## Testé

- Intégration `salle-modeles` : étoile posée, retirée, ordre, événement sans contenu, refus pour un agent.
- Bout en bout `lot-5` : ligne repliée puis dépliée sur Sport, étoile dans la bibliothèque (accessibilité comprise).

## Suite du même jour : conseil de charge et série en un geste

- **Conseil de charge** (`src/domains/sport/progression.ts`, fonction pure) : la règle validée par Alex. Premier passage, la charge de base du modèle ; tout réussi une fois, encore une fois ; tout réussi deux séances de suite à la même charge, un cran de plus ; presque réussi, même charge ; deux séances ratées de suite, un cran de moins. Forme du jour moyenne, pas de hausse ; basse, pas de hausse et une série de moins. « Réussi » : autant de séries que prévu, à la charge de travail, avec au moins les répétitions visées (le haut de la fourchette quand il y en a une).
- **Palier par exercice** : colonne `sport_exercises.load_step` (migration `202612301744_sport_exercices_palier.sql`), champ « Palier de progression » dans la bibliothèque. Vide : 2,5 kg ou 5 lb.
- **Dans la fiche d'une séance** : chaque exercice du modèle affiche « Conseil du jour : 4 × 10 à 42,5 kg » et sa raison. Un bouton « Série n faite : 10 × 42,5 kg » note la série telle que conseillée, en un geste ; les cases restent dessous, pré-remplies avec le conseil, pour noter autre chose.
- **Forme du jour** : lue seulement pour une séance d'aujourd'hui et si elle est activée dans les réglages du sport. Seul son niveau sert, dans SYLAS ; rien n'est envoyé à une IA.

Testé : unitaire `progression` (six cas), intégration `salle-performances` (conseil, forme basse, exercice hors modèle) et `salle-modeles` (palier), bout en bout `lot-5` (conseil affiché, série notée en un geste).

## Reste, de la maquette

- Écran de suivi par exercice (graphique des charges, dernières séances).
- Superset entre deux exercices ; écran ordinateur à deux colonnes avec toutes les séries sur une ligne.
- La même ligne repliée dans l'agenda ; l'étoile dans la fiche d'une séance.
