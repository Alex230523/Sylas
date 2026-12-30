# 30 décembre 2026 (c) — Agenda : la case d'une tâche disparaît quand son bloc est trop étroit

## Le problème

Depuis « Agenda : tâches et carnet commun » (29/12), une tâche placée dans un créneau porte une case de 24 px posée sur son lien. Quand la tâche est à côté d'un rendez-vous à la même heure, son bloc ne fait plus qu'une quarantaine de pixels : la case couvre presque tout le lien, qui n'a plus les 24 px de cible exigés (WCAG 2.5.8). Le parcours `socle` « agenda : événement créé dans SYLAS et tâche placée dans un créneau au clavier » échouait alors sur le contrôle d'accessibilité. Vu le 30/12 vers 2 h 30 ; les passages de la veille au soir réussissaient.

## La correction

Le bloc d'une tâche mesure sa propre largeur (`container-type: inline-size`). Sous 56 px, la case n'est plus affichée : la tâche s'ouvre et se coche dans sa fiche, ou dans la vue « Jour », où le bloc est large. Rien d'autre ne change.

## Vérifié

Le parcours `socle` complet, relancé à la même heure : 19 réussis (il échouait avant la correction).
