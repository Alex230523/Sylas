# 31/12/2026 (a) — Superset entre deux exercices d'une séance

Suite de la maquette des séances de salle validée par Alex le 30/12 (https://claude.ai/artifact/VjUWXVVaXJQKND5FoMdaoM, écran 3), après #345 et #351.

## Fait

- **Une case par ligne** dans l'éditeur des exercices d'une séance type (Sport › Plan › Rotation) : « En superset avec l'exercice précédent ». Deux lignes liées font une paire ; trois de suite, un circuit. La première ligne n'a pas la case.
- **Stockage** : colonne `sport_routine_exercises.superset_prev` (migration `202612311054_sport_superset.sql`), champ `supersetWithPrevious` de la prescription, gardé par la duplication et par l'instantané de chaque séance faite. Les instantanés d'avant n'ont pas le champ : ils se lisent comme « pas de superset ».
- **Affichage** : un « ↔ » devant l'exercice lié, partout où les exercices d'une séance sont listés (ligne dépliée de Sport, rotation, séance prévue dans la fiche d'une séance), avec le texte « En superset avec l'exercice précédent » pour un lecteur d'écran. Dans la saisie des séries, chaque exercice d'une paire dit avec lequel il s'enchaîne.
- Le superset ne change ni le conseil de charge ni les repos écrits : il dit seulement d'enchaîner.

## Testé

- Unitaire `salle-modeles-40` : la ligne marquée, jamais la première, le texte de la séance.
- Intégration `salle-modeles` : enregistrement, première ligne ignorée, duplication, action.
- Bout en bout `lot-5` : case cochée dans l'éditeur, « ↔ » dans la rotation, accessibilité.

## Suite du même jour : les séries côte à côte sur un écran large

- Dans la fiche d'une séance, les séries notées d'un exercice se rangent côte à côte à partir de 1 100 px de large (classe `.set-list`), l'une sous l'autre en dessous. La fiche avait déjà ses deux colonnes sur ordinateur (séries à gauche, silhouette à droite).
- Testé : bout en bout `lot-5`, à 1 440 px puis à 390 px.

## Suite du même jour : une case par série prévue

- Dans la fiche d'une séance, le bouton unique « Série n faite » devient **une case par série qu'il reste à faire** (liste « Séries à faire de … ») : le numéro, le nombre et le poids déjà remplis avec le conseil, et un bouton ✓. Un geste si tout est comme prévu ; sinon Alex change le nombre ou le poids avant de cocher. Les cases s'alignent sur un écran large comme les séries notées, et s'empilent sur téléphone (écrans 2 et 5 de la maquette).
- La saisie libre (série en plus, secondes ou mètres) reste là, repliée sous « Noter autrement ». Un exercice sans conseil (hors modèle, ou en secondes) garde la saisie libre telle qu'avant.
- Testé : bout en bout `lot-5` (quatre cases pré-remplies, trois séries notées depuis leurs cases, une série annulée qui rend une case, accessibilité).

## Suite du même jour : les séances de la semaine dans la fiche

- La fiche d'une séance a un panneau « Cette semaine-là » : les séances du lundi au dimanche de cette semaine (faites, à confirmer, prévues), une ligne chacune, dans l'ordre des jours. Celle qu'on regarde est marquée ; les autres sont des liens. Lecture seule, avec les lectures existantes (`listWorkouts`, `listPlannedSessions`).
- Testé : bout en bout `lot-5`.

## Reste, de la maquette

- Rien de connu. La fiche garde sa mise en page (séries à gauche, silhouette à droite) plutôt que les deux colonnes exactes de l'écran 5.
