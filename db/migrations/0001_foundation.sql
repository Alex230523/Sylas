-- Lot 00 · Fondations techniques de la base SYLAS.
-- Extensions, fonctions utilitaires partagées par toutes les tables, et
-- configuration de recherche plein texte en français insensible aux accents.

-- La recherche en français a besoin d'une base UTF-8 : en SQL_ASCII, « réunion »
-- serait coupé en « r » + « union ». On refuse de continuer plutôt que de
-- produire un index de recherche faux sans le dire.
DO $$
BEGIN
  IF (SELECT pg_encoding_to_char(encoding) FROM pg_database WHERE datname = current_database()) <> 'UTF8' THEN
    RAISE EXCEPTION 'La base % doit être créée en UTF8 (voir db/README.md).', current_database();
  END IF;
END
$$;

-- Recherche approximative (« trigrammes ») et suppression des accents.
-- Ces deux extensions sont « trusted » : le propriétaire de la base peut les créer.
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE EXTENSION IF NOT EXISTS unaccent;

-- unaccent() n'est pas IMMUTABLE (le dictionnaire pourrait changer) ; cette
-- enveloppe fixe le dictionnaire et peut donc servir dans un index.
CREATE FUNCTION f_unaccent(text) RETURNS text
  LANGUAGE sql IMMUTABLE PARALLEL SAFE STRICT
  AS $$ SELECT public.unaccent('public.unaccent'::regdictionary, $1) $$;

-- « sylas_fr » : le français de PostgreSQL (racines, mots vides) sans accents.
-- Chercher « ete » trouve « été », chercher « reunions » trouve « réunion ».
CREATE TEXT SEARCH CONFIGURATION sylas_fr (COPY = pg_catalog.french);
ALTER TEXT SEARCH CONFIGURATION sylas_fr
  ALTER MAPPING FOR hword, hword_part, word WITH public.unaccent, french_stem;

-- Tient la colonne updated_at à jour sur chaque table qui en possède une.
CREATE FUNCTION set_updated_at() RETURNS trigger
  LANGUAGE plpgsql
  AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END
$$;

-- Bloque toute modification d'une table en ajout seul (journal d'audit).
CREATE FUNCTION forbid_change() RETURNS trigger
  LANGUAGE plpgsql
  AS $$
BEGIN
  RAISE EXCEPTION 'La table % est en ajout seul : % interdit.', TG_TABLE_NAME, TG_OP
    USING ERRCODE = 'insufficient_privilege';
END
$$;

-- Repère lu par les tests de recette (scripts/migrate.ts --status).
CREATE TABLE platform_metadata (
  key text PRIMARY KEY,
  value text NOT NULL
);
INSERT INTO platform_metadata (key, value) VALUES ('foundation', 'lot-00');
