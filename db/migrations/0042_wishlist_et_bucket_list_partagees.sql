-- 0042_wishlist_et_bucket_list_partagees.sql
-- Pourquoi cette migration : deux espaces de plus pour les proches (lot 16,
-- suite du 16 décembre), et les détails de la bucket list repris de Notion.
--
-- - « Wishlist » : un proche voit les envies d'Alex et peut en marquer une
--   « déjà prise ». Les autres proches le voient ; Alex, jamais (la surprise).
-- - « Bucket list » : un proche la consulte, sans rien y changer.
-- - `bucket_details` : ce que la Travel Bucket List de Notion dit de chaque
--   destination (statut, continent, type, budget, saison, durée, favori).
--
-- Rappel : ne plus jamais modifier ce fichier une fois appliqué.

-- ── Deux espaces de plus ──────────────────────────────────────────────
ALTER TABLE member_spaces DROP CONSTRAINT member_spaces_space_check;
ALTER TABLE member_spaces ADD CONSTRAINT member_spaces_space_check
  CHECK (space IN ('maison', 'streameo', 'calendrier', 'vacances', 'livres', 'wishlist', 'bucket-list'));
-- La bucket list se consulte seulement, comme le calendrier.
ALTER TABLE member_spaces ADD CONSTRAINT member_spaces_bucket_read_only CHECK (space <> 'bucket-list' OR level = 'read');

-- ── « Déjà pris » ─────────────────────────────────────────────────────
-- Une envie n'est prise que par un proche à la fois. Aucune page ni aucune
-- requête d'Alex ne lit cette table : seul l'espace des proches la montre.
CREATE TABLE wish_reservations (
  wish_item_id uuid PRIMARY KEY REFERENCES wishes (item_id) ON DELETE CASCADE,
  -- Retirer l'accès du proche efface ce qu'il avait pris.
  user_id text NOT NULL REFERENCES "user" (id) ON DELETE CASCADE,
  reserved_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX wish_reservations_user_idx ON wish_reservations (user_id);

-- ── Détails de la bucket list (import de la Travel Bucket List de Notion) ─
CREATE TABLE bucket_details (
  item_id uuid PRIMARY KEY REFERENCES items (id) ON DELETE CASCADE,
  -- Want to go → envie, In Planning → en préparation, Visited → vécue (la ligne est alors cochée).
  status text NOT NULL DEFAULT 'want' CHECK (status IN ('want', 'planning', 'done')),
  continents text[] NOT NULL DEFAULT '{}' CHECK (cardinality(continents) <= 6),
  trip_types text[] NOT NULL DEFAULT '{}' CHECK (cardinality(trip_types) <= 7),
  budget text CHECK (budget IS NULL OR budget IN ('€', '€€', '€€€')),
  seasons text[] NOT NULL DEFAULT '{}' CHECK (cardinality(seasons) <= 5),
  durations text[] NOT NULL DEFAULT '{}' CHECK (cardinality(durations) <= 5),
  nights integer CHECK (nights IS NULL OR nights BETWEEN 0 AND 365),
  favorite boolean NOT NULL DEFAULT false,
  booked boolean NOT NULL DEFAULT false,
  planned_time text CHECK (planned_time IS NULL OR length(planned_time) <= 100)
);

-- ── Ce qu'un proche lit (seconde barrière de l'ADR 0046) ──────────────
-- Les envies et la bucket list vivent dans `items` (titre, résumé,
-- métadonnées) : plutôt que d'ouvrir ces colonnes au rôle des proches pour
-- toutes les lignes, deux fonctions choisissent les lignes ET les colonnes.
-- Elles tournent avec les droits de leur propriétaire (SECURITY DEFINER),
-- vérifient l'espace du proche posé par withMemberScope, et ne rendent rien
-- à quelqu'un d'autre — Alex compris : sa wishlist à lui ne passe jamais par là.

CREATE FUNCTION sylas_shared_wishlist()
  RETURNS TABLE (
    id uuid,
    title text,
    notes text,
    price_cents bigint,
    url text,
    priority text,
    category text,
    created_at timestamptz,
    taken boolean,
    taken_by_me boolean,
    taken_by text
  )
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $$
    SELECT w.item_id, i.title, i.summary, w.price_cents, w.url, w.priority, w.category, i.created_at,
           r.user_id IS NOT NULL, coalesce(r.user_id = sylas_member_id(), false), u.name
      FROM wishes w
      JOIN items i ON i.id = w.item_id
      LEFT JOIN wish_reservations r ON r.wish_item_id = w.item_id
      LEFT JOIN "user" u ON u.id = r.user_id
     WHERE sylas_member_can('wishlist') AND w.obtained_on IS NULL AND i.archived_at IS NULL
  $$;

CREATE FUNCTION sylas_shared_bucket()
  RETURNS TABLE (
    id uuid,
    title text,
    done boolean,
    done_on text,
    status text,
    continents text[],
    trip_types text[],
    budget text,
    seasons text[],
    durations text[],
    favorite boolean,
    created_at timestamptz
  )
  LANGUAGE sql STABLE SECURITY DEFINER
  SET search_path = public, pg_temp
  AS $$
    SELECT i.id, i.title, coalesce((i.metadata->>'done')::boolean, false), i.metadata->>'doneOn',
           d.status, coalesce(d.continents, '{}'), coalesce(d.trip_types, '{}'), d.budget, coalesce(d.seasons, '{}'),
           coalesce(d.durations, '{}'), coalesce(d.favorite, false), i.created_at
      FROM items i
      LEFT JOIN bucket_details d ON d.item_id = i.id
     WHERE sylas_member_can('bucket-list') AND i.kind = 'goal' AND i.metadata->>'list' = 'lore' AND i.archived_at IS NULL
  $$;

REVOKE ALL ON FUNCTION sylas_shared_wishlist() FROM PUBLIC;
REVOKE ALL ON FUNCTION sylas_shared_bucket() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION sylas_shared_wishlist() TO sylas_member;
GRANT EXECUTE ON FUNCTION sylas_shared_bucket() TO sylas_member;
