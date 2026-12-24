-- Streameo : « À voir », la liste d'envies d'Alex (films, séries, vidéos), avec un mot sur le
-- moment (« avant le voyage ») et, s'il le veut, un soir prévu. Tenue dans SYLAS : Streameo
-- n'envoie que ce qui est regardé, pas ce qu'on a envie de regarder.
CREATE TABLE media_watchlist (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL CHECK (length(trim(title)) BETWEEN 1 AND 200),
  kind text NOT NULL DEFAULT 'movie' CHECK (kind IN ('movie', 'series', 'video')),
  note text CHECK (note IS NULL OR length(note) <= 200),
  planned_on date,
  -- Vu : la ligne reste quelques jours sous la liste, puis ne s'affiche plus.
  seen_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX media_watchlist_open ON media_watchlist (created_at) WHERE seen_at IS NULL;
