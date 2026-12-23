-- 202612230901_contacts_competences.sql
-- Pourquoi cette migration : Communication V7, étape 09D (C11). Les compétences d'une personne, telles qu'Alex les
-- écrit (« levée de fonds » et « fundraising » se regroupent à l'écran, jamais en base). Une compétence renseignée
-- et une compétence confirmée se distinguent ; la disponibilité de la personne n'est jamais supposée.
-- Propre à SYLAS : rien ne part vers iCloud.
-- Rappel : ne plus jamais modifier ce fichier une fois appliqué (ni le renommer une fois sur main).

CREATE TABLE crm_skills (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  person_item_id uuid NOT NULL REFERENCES crm_people (item_id) ON DELETE CASCADE,
  -- Le terme d'origine, jamais remplacé par une variante.
  label text NOT NULL CHECK (length(btrim(label)) BETWEEN 2 AND 80),
  domain text CHECK (domain IS NULL OR length(btrim(domain)) BETWEEN 2 AND 60),
  -- D'où Alex le sait (« a monté le dossier de 2025 »).
  context text CHECK (context IS NULL OR length(btrim(context)) BETWEEN 1 AND 200),
  source text NOT NULL DEFAULT 'manual' CHECK (source IN ('manual', 'icloud', 'mail', 'message', 'calendar', 'import', 'suggestion')),
  validation text NOT NULL DEFAULT 'validated' CHECK (validation IN ('validated', 'suggested', 'rejected')),
  -- NULL : renseignée, pas confirmée.
  confirmed_on date,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX crm_skills_person_label ON crm_skills (person_item_id, lower(btrim(label)));
