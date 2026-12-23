-- 202612221938_contacts_a_completer.sql
-- Pourquoi cette migration : Communication V7, étape 08B (C8, C12). La file « À compléter » se calcule à partir du
-- carnet ; seules les réponses d'Alex sont gardées (une question traitée ne revient pas sans élément nouveau, « Ne
-- plus demander » vaut pour la personne et le genre de question). Chaque mise à jour d'une fiche venue de la file
-- (confirmée, corrigée ou automatique) est historisée et annulable. Les langues parlées entrent dans la fiche (champ
-- propre à SYLAS, jamais envoyé vers iCloud).
-- Rappel : ne plus jamais modifier ce fichier une fois appliqué (ni le renommer une fois sur main).

ALTER TABLE crm_people ADD COLUMN languages text[] NOT NULL DEFAULT '{}'
  CHECK (cardinality(languages) <= 10);

CREATE TABLE crm_queue_decisions (
  -- La question précise (genre, personne, élément qui la motive) : une réponse ne vaut que pour elle.
  fingerprint text PRIMARY KEY CHECK (length(fingerprint) BETWEEN 3 AND 400),
  kind text NOT NULL CHECK (kind ~ '^[a-z_]{2,40}$'),
  person_id uuid REFERENCES crm_people (item_id) ON DELETE CASCADE,
  decision text NOT NULL CHECK (decision IN ('confirmed', 'corrected', 'unknown', 'later', 'never')),
  -- « Plus tard » : la question revient à cette date.
  until date,
  decided_at timestamptz NOT NULL DEFAULT now(),
  CHECK (decision <> 'later' OR until IS NOT NULL)
);
CREATE INDEX crm_queue_decisions_never ON crm_queue_decisions (kind, person_id) WHERE decision = 'never';

CREATE TABLE crm_field_changes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  person_id uuid NOT NULL REFERENCES crm_people (item_id) ON DELETE CASCADE,
  field text NOT NULL CHECK (field IN ('given_name', 'family_name', 'organization', 'job_title', 'emails', 'phones')),
  -- Valeurs avant et après (JSON pour les listes d'adresses et de numéros) : l'annulation remet l'ancienne.
  old_value text CHECK (old_value IS NULL OR length(old_value) <= 20000),
  new_value text CHECK (new_value IS NULL OR length(new_value) <= 20000),
  -- D'où vient la valeur : un mail (et lequel), une affiliation, ou la réponse d'Alex dans la file.
  source text NOT NULL CHECK (source IN ('mail', 'affiliation', 'queue')),
  source_item_id uuid REFERENCES items (id) ON DELETE SET NULL,
  source_date date,
  origin text NOT NULL CHECK (origin IN ('auto', 'confirmed', 'corrected')),
  created_at timestamptz NOT NULL DEFAULT now(),
  undone_at timestamptz
);
CREATE INDEX crm_field_changes_person ON crm_field_changes (person_id, created_at DESC);
