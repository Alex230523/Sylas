# 0075 — Objectifs › Apprendre : compétences et domaines, plan et temps passé

- **Date** : 2026-12-29
- **Statut** : Acceptée (demande d'Alex du 29 décembre 2026 : « apprendre de nouveaux skills et me spécialiser dans certains domaines de connaissance (objectif, combien de temps, plan) et pouvoir lister ce que je voudrais apprendre » ; temps : « les deux », séances de concentration rattachées et saisie à la main)
- **Lot** : hors lot, suite de l'[ADR 0074](0074-objectifs-reunis.md)

## Contexte

Rien dans SYLAS ne disait ce qu'Alex veut apprendre, ni où il en est. Les séances de concentration (plan unique 24) mesurent déjà du temps, mais sur une tâche.

## Décision

- **Un apprentissage est un élément `learning`** avec une ligne `learning_goals` : une sorte (compétence ou domaine de connaissance), un état, une durée visée en heures, un début, une échéance. Son titre et « ce que je saurai faire » sont dans l'élément.
- **Cinq états** : « À apprendre un jour » (la liste d'envies, état par défaut), « En cours », « En pause », « Acquis », « Abandonné ». Commencer date le début, « Acquis » date la fin ; rouvrir efface la fin.
- **Le plan** est une liste d'étapes à cocher (`learning_steps`), dans l'ordre d'ajout, avec une date facultative. Cocher date l'étape une seule fois.
- **Le temps a deux sources, additionnées, jamais recopiées** :
  - ce qu'Alex note à la main (`learning_time` : jour, minutes, note) ;
  - les **séances de concentration terminées** des tâches reliées à l'apprentissage par un lien universel (quel que soit le sens ou la relation), chaque tâche comptée une fois. Une séance compte ce qui était prévu moins ce qui restait à sa fin. Une séance encore ouverte ne compte pas.
- **Relier une tâche** : un bouton crée une tâche « Lié à » l'apprentissage ; une tâche existante se relie par le panneau « Liens ». Aucune colonne ajoutée aux tâches ni aux séances.
- **L'avancement** : le temps passé sur la durée visée quand il y en a une ; sinon les étapes cochées ; sinon rien à mesurer, et l'écran le dit. Le rythme (en avance, en retard) se calcule comme pour les autres objectifs, entre le début et l'échéance.
- **Dans l'aperçu des objectifs** : un apprentissage en cours, acquis ou abandonné est une carte « Apprendre ». La liste d'envies et les pauses n'y sont pas.
- **Écritures par des actions** `objectives.learning.*`, `objectives.learning_step.*`, `objectives.learning_time.*`, `objectives.learning_task.add`, toutes sur validation pour une IA.
- **Un événement** `objective.learning_changed` dit la partie touchée, l'action et la sorte ; jamais un titre, une étape ni une note.

## Conséquences

- Terminer une tâche reliée ne coche aucune étape : le plan et les tâches sont deux listes. Les relier étape par étape pourra venir si l'usage le demande.
- Retirer un apprentissage archive l'élément ; ses tâches restent dans Tâches.
- Un temps saisi par erreur sur une séance de concentration se corrige dans la séance, pas ici.
- Les tables ne sont pas accordées au rôle des proches.

## Alternatives écartées

- **Une colonne « apprentissage » sur les séances de concentration** : une migration sur une table existante et un choix de plus au lancement d'une séance, alors que le lien universel suffit.
- **Faire de chaque étape une tâche** : un plan de vingt étapes remplirait les Tâches de lignes sans date.
- **Recopier le temps des séances dans `learning_time`** : deux vérités dès qu'un lien change.
