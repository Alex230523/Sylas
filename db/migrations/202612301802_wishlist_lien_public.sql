-- 202612301802_wishlist_lien_public.sql
-- Pourquoi cette migration : Alex veut partager sa wishlist par un lien, sans compte (30/12/2026). Qui a le lien voit
-- les envies et coche « je l'ai pris » ; les autres le voient, Alex jamais. Le lien est un secret : seule son
-- empreinte est gardée. Aucune page d'Alex ne lit wish_public_claims.
-- Rappel : ne plus jamais modifier ce fichier une fois appliqué (ni le renommer une fois sur main).

CREATE TABLE wish_share_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  -- SHA-256 du jeton (256 bits au hasard) : le lien lui-même n'est montré qu'une fois, à sa création.
  token_hash text NOT NULL UNIQUE CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  -- Pour qu'Alex s'y retrouve (« Famille », « Anniversaire »).
  label text NOT NULL CHECK (length(trim(label)) BETWEEN 1 AND 80),
  created_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz
);

CREATE TABLE wish_public_claims (
  -- Une envie n'est prise qu'une fois (par un proche de SYLAS ou par un visiteur du lien).
  wish_item_id uuid PRIMARY KEY REFERENCES wishes (item_id) ON DELETE CASCADE,
  link_id uuid NOT NULL REFERENCES wish_share_links (id) ON DELETE CASCADE,
  -- Le prénom que le visiteur a bien voulu laisser, pour les autres visiteurs.
  taken_by text CHECK (taken_by IS NULL OR length(taken_by) BETWEEN 1 AND 60),
  taken_at timestamptz NOT NULL DEFAULT now()
);

-- Les proches voient aussi ce qu'un visiteur du lien a pris (même colonnes qu'en 0042).
CREATE OR REPLACE FUNCTION sylas_shared_wishlist()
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
           r.user_id IS NOT NULL OR c.wish_item_id IS NOT NULL, coalesce(r.user_id = sylas_member_id(), false),
           coalesce(u.name, c.taken_by)
      FROM wishes w
      JOIN items i ON i.id = w.item_id
      LEFT JOIN wish_reservations r ON r.wish_item_id = w.item_id
      LEFT JOIN "user" u ON u.id = r.user_id
      LEFT JOIN wish_public_claims c ON c.wish_item_id = w.item_id
     WHERE sylas_member_can('wishlist') AND w.obtained_on IS NULL AND i.archived_at IS NULL
  $$;
