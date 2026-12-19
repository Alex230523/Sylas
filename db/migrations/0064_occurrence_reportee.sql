-- Pourquoi cette migration : plan unique du 18/12/2026, étape 22. « Reporter à
-- demain » une tâche répétée ne doit déplacer que CETTE occurrence, pas la
-- série : une tâche « chaque mois » prévue le 28 et reportée au 29 revient
-- le 28 du mois suivant.
--
-- `series_due_on` garde la date que la série avait prévue pour l'occurrence,
-- quand elle a été reportée seule ; la suivante se calcule depuis elle.
-- Vide le reste du temps (une échéance changée depuis la tâche déplace la
-- série, comme avant).
-- Rappel : ne plus jamais modifier ce fichier une fois appliqué.

ALTER TABLE tasks ADD COLUMN series_due_on date;
