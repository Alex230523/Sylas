-- Historique du conseiller sport (31/12/2026, maquette « Un seul conseiller » validée par Alex) : chaque
-- conseil reçu — règle de SYLAS ou texte de l'IA — et ce qu'Alex en a fait. Le texte nomme ses séances et
-- parle de sa forme : il est chiffré (contexte « sport:conseil-historique:<id> »).
CREATE TABLE sport_advice_log (
  id uuid PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  source text NOT NULL CHECK (source IN ('rule', 'ai')),
  scope text NOT NULL CHECK (scope IN ('week', 'gym', 'run')),
  kind text NOT NULL CHECK (kind IN ('text', 'add', 'move', 'cancel', 'load')),
  -- Le même conseil ne s'écrit qu'une fois : une proposition refusée ne revient pas.
  dedupe_key text NOT NULL UNIQUE CHECK (length(dedupe_key) BETWEEN 1 AND 200),
  body_enc text NOT NULL,
  decision text NOT NULL DEFAULT 'read' CHECK (decision IN ('read', 'accepted', 'refused')),
  decided_at timestamptz
);
CREATE INDEX sport_advice_log_created_idx ON sport_advice_log (created_at DESC);
