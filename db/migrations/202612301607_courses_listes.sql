-- 202612301607_courses_listes.sql
-- Pourquoi cette migration : demande d'Alex du 30/12/2026 (ADR 0080). Plusieurs
-- listes de courses, chacune avec un nom : c'est ce qu'Alex appelle un magasin
-- (« Colruyt », « Brico »). Un article sans liste est « à ranger » : c'est là
-- qu'arrive ce que SYLAS ajoute seul (stock bas). Une liste peut se relier à un
-- rendez-vous de l'agenda, pour la retrouver en ouvrant le rendez-vous.
-- Aucun accord au rôle des proches : comme la liste, ces lignes restent à Alex.
-- Rappel : ne plus jamais modifier ce fichier une fois appliqué (ni le renommer une fois sur main).

CREATE TABLE shopping_lists (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 60),
  -- Le rendez-vous relié (un élément de l'agenda). Supprimé de l'agenda, la liste reste, sans lien.
  event_item_id uuid REFERENCES items (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
-- Deux listes ne portent pas le même nom, à la casse près.
CREATE UNIQUE INDEX shopping_lists_name ON shopping_lists (lower(btrim(name)));
CREATE INDEX shopping_lists_event ON shopping_lists (event_item_id) WHERE event_item_id IS NOT NULL;

-- Vide : « à ranger ». Une liste supprimée y renvoie ses articles.
ALTER TABLE shopping_list_items ADD COLUMN list_id uuid REFERENCES shopping_lists (id) ON DELETE SET NULL;
CREATE INDEX shopping_list_items_list ON shopping_list_items (list_id) WHERE done_at IS NULL;
