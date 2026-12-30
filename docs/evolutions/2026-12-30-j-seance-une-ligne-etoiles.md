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

## Reste, de la maquette

- Écran de séance : séries pré-remplies avec le conseil, une case par série.
- Conseil de poids pour la fois suivante (règle validée par Alex : deux réussites de suite, un cran de plus ; presque réussi, même poids ; deux échecs, un cran de moins ; forme moyenne ou basse, pas de hausse), palier de progression par exercice, et écran de suivi par exercice.
- Superset entre deux exercices ; création et modification depuis un écran unique ; version ordinateur à deux colonnes.
- La même ligne repliée dans l'agenda.
