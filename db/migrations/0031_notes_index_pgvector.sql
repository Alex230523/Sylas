-- 0031_notes_index_pgvector.sql
-- Pourquoi cette migration : la recherche par le sens comparait chaque
-- question à tous les morceaux de notes (ADR 0032). Là où pgvector est
-- installé (l'image de production et la CI), un index HNSW sur les vecteurs
-- de 384 dimensions (multilingual-e5-small) trouve les plus proches sans tout
-- parcourir. Le PostgreSQL embarqué du poste de dev n'a pas l'extension :
-- rien n'est créé, et SYLAS garde la comparaison complète (même résultat).
-- Les vecteurs restent des real[] : l'index porte sur leur conversion.
-- Rappel : ne plus jamais modifier ce fichier une fois appliqué.

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_available_extensions WHERE name = 'vector') THEN
    CREATE EXTENSION IF NOT EXISTS vector;
    -- Produit scalaire (vecteurs normalisés : c'est le cosinus, comme sylas_dot).
    CREATE INDEX note_chunks_embedding_384 ON note_chunks
      USING hnsw ((embedding::vector(384)) vector_ip_ops)
      WHERE cardinality(embedding) = 384;
  END IF;
EXCEPTION WHEN insufficient_privilege THEN
  -- Un rôle sans droit de créer l'extension : la recherche reste complète.
  RAISE NOTICE 'pgvector non installé (droits insuffisants) : recherche par le sens sans index';
END
$$;
