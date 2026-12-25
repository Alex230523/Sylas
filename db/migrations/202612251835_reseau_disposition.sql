-- 202612251835_reseau_disposition.sql
-- Pourquoi cette migration : Communication V7, étape 16C (C10). Dans « Mon réseau », Alex peut déplacer une bulle ou
-- figer la disposition : seule la place à l'écran change, jamais la proximité, un lien ou une étiquette. SYLAS pose
-- aussi de rares questions concrètes sur une place ; une question à laquelle Alex a répondu ne revient pas.
-- Seulement additive : l'ancien code ignore ces colonnes.
-- Rappel : ne plus jamais modifier ce fichier une fois appliqué (ni le renommer une fois sur main).

ALTER TABLE crm_network_people
  -- Place choisie à l'écran, en unités de la carte (Alex au centre) ; NULL : la place calculée.
  ADD COLUMN map_x real CHECK (map_x BETWEEN -480 AND 480),
  ADD COLUMN map_y real CHECK (map_y BETWEEN -480 AND 480),
  ADD COLUMN questions_closed text[] NOT NULL DEFAULT '{}' CHECK (questions_closed <@ ARRAY['proche', 'garder']),
  ADD CONSTRAINT crm_network_people_place CHECK ((map_x IS NULL) = (map_y IS NULL));
