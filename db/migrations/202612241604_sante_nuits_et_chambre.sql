-- 202612241604_sante_nuits_et_chambre.sql
-- Pourquoi cette migration : rapprocher, dans la zone santé seulement, les nuits
-- d'Alex et les relevés des capteurs de sa chambre (ADR 0059 et 0060). C'est un
-- choix d'Alex, coupé par défaut : cette ligne garde s'il l'a activé et quels
-- capteurs suivis (home_sensor_tracking) il a désignés. Aucun résultat n'est
-- stocké : le rapprochement est calculé à l'ouverture de la page.
-- Aucun accord au rôle des proches.
-- Rappel : ne plus jamais modifier ce fichier une fois appliqué (ni le renommer une fois sur main).

CREATE TABLE health_sleep_environment (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  enabled boolean NOT NULL DEFAULT false,
  entity_ids text[] NOT NULL DEFAULT '{}' CHECK (cardinality(entity_ids) <= 6),
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO health_sleep_environment (id) VALUES (true);
