-- 0049_casquettes_et_habitudes.sql
-- Pourquoi cette migration : demandes d'Alex du 17/12/2026.
-- 1. Couleurs : Santé rose, Sport gris (une casquette à part, liée à la santé
--    par ses habitudes), Tigerstorm d'un orange plus vif ; Perso quitte le rose.
-- 2. Sous-casquettes : Perso se range en Couple, Famille, Amis (avec la
--    « Teuf » d'Apple Calendar) et Vacances ; Foyer (le « Ménage » d'Apple
--    Calendar : courses, soin de soi, nettoyage) est une casquette à part.
-- 3. Les calendriers d'Apple déjà connus prennent la casquette de leur nom.
-- 4. Les habitudes dont Alex a parlé sont créées, avec leur coche automatique.
-- Seules les valeurs d'origine changent : une couleur, un nom ou un réglage
-- déjà modifié par Alex reste tel quel.
-- Rappel : ne plus jamais modifier ce fichier une fois appliqué.

-- Une sous-casquette a une casquette mère (un seul niveau) : filtrer « Perso »
-- montre aussi Couple, Famille, Amis et Vacances.
ALTER TABLE contexts ADD COLUMN parent_id text REFERENCES contexts (id) ON UPDATE CASCADE ON DELETE SET NULL;
ALTER TABLE contexts ADD CONSTRAINT contexts_parent_not_self CHECK (parent_id IS NULL OR parent_id <> id);

CREATE FUNCTION contexts_one_level() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.parent_id IS NOT NULL AND EXISTS (SELECT 1 FROM contexts WHERE id = NEW.parent_id AND parent_id IS NOT NULL) THEN
    RAISE EXCEPTION 'une sous-casquette ne peut pas avoir de sous-casquette' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.parent_id IS NOT NULL AND EXISTS (SELECT 1 FROM contexts WHERE parent_id = NEW.id) THEN
    RAISE EXCEPTION 'une casquette mère ne peut pas devenir une sous-casquette' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER contexts_one_level BEFORE INSERT OR UPDATE OF parent_id ON contexts
  FOR EACH ROW EXECUTE FUNCTION contexts_one_level();

-- Couleurs (valeurs d'origine ou celles du 16/12 seulement).
UPDATE contexts SET color = '#DB2777' WHERE id = 'sante' AND color IN ('#047857', '#F472B6');
UPDATE contexts SET color = '#F97316' WHERE id = 'tigerstorm' AND color IN ('#EA580C', '#F59E0B');
UPDATE contexts SET color = '#4F46E5' WHERE id = 'perso' AND color IN ('#BE185D', '#7DD3FC');

-- Nouvelles casquettes : rien ne change si Alex en a déjà créé une du même nom.
INSERT INTO contexts (id, label, color, position) VALUES
  ('sport', 'Sport', '#6B7280', 75),
  ('foyer', 'Foyer', '#CA8A04', 15)
ON CONFLICT (id) DO NOTHING;
INSERT INTO contexts (id, label, color, position, parent_id) VALUES
  ('couple', 'Couple', '#E11D48', 11, 'perso'),
  ('famille', 'Famille', '#7C3AED', 12, 'perso'),
  ('amis', 'Amis', '#0EA5E9', 13, 'perso'),
  ('vacances', 'Vacances', '#0D9488', 14, 'perso')
ON CONFLICT (id) DO NOTHING;

-- Calendriers d'Apple déjà connus : la casquette de leur nom, s'ils n'en ont
-- pas ou seulement « Perso ». « Teuf » va dans Amis, « Ménage » dans Foyer.
UPDATE calendars SET context_id = CASE
    WHEN lower(display_name) IN ('teuf', 'amis', 'ami', 'potes', 'soirées', 'soirees') THEN 'amis'
    WHEN lower(display_name) IN ('famille', 'family') THEN 'famille'
    WHEN lower(display_name) IN ('couple', 'amour', 'nous') THEN 'couple'
    WHEN lower(display_name) IN ('vacances', 'voyages', 'voyage', 'holidays') THEN 'vacances'
    WHEN lower(display_name) IN ('ménage', 'menage', 'foyer', 'maison', 'courses') THEN 'foyer'
    WHEN lower(display_name) IN ('sport', 'entraînement', 'entrainement', 'salle') THEN 'sport'
    WHEN lower(display_name) IN ('santé', 'sante', 'médical', 'medical') THEN 'sante'
    ELSE context_id
  END
WHERE removed_at IS NULL AND (context_id IS NULL OR context_id = 'perso');

-- Habitudes d'Alex (17/12), créées seulement si aucune habitude active ne porte
-- déjà ce nom. Course et salle se cochent seules d'après les séances (Apple
-- Santé, arrivée à la Basic-Fit confirmée), la méditation d'après les minutes de
-- pleine conscience, le sommeil d'après la nuit.
INSERT INTO habits (name, frequency, auto_rule, position)
SELECT v.name, 'daily', v.rule::jsonb, v.position
  FROM (VALUES
    ('Méditation 15 min', '{"kind":"mindful","minMinutes":15}', 100),
    ('Course 20 min', '{"kind":"workout","sport":"running","minMinutes":20}', 110),
    ('Salle', '{"kind":"workout","sport":"strength","minMinutes":0}', 120),
    ('Lecture 10 pages', NULL, 130),
    ('Sommeil 7 h', '{"kind":"sleep","minHours":7}', 140),
    ('+1 social', NULL, 150)
  ) AS v (name, rule, position)
 WHERE NOT EXISTS (SELECT 1 FROM habits h WHERE lower(h.name) = lower(v.name) AND h.archived_at IS NULL);
