-- Communication V7, étape 06B (C6) : les rencontres notées par Alex (« Je l'ai croisé »).
-- Une rencontre est un compte rendu commun : plusieurs personnes peuvent y être, une correction le change pour
-- toutes. La date du fait (occurred_at) est distincte de la date de saisie (created_at) ; une date approximative
-- est dite. Une rencontre rattachée à une occurrence d'événement y confirme aussi la présence et la rencontre
-- (calendar_participants). Additive : aucune donnée existante n'est modifiée.

CREATE TABLE crm_encounters (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  occurred_at timestamptz NOT NULL,
  -- La date exacte n'est pas connue : l'écran l'écrit « vers le … ».
  approximate boolean NOT NULL DEFAULT false,
  place text CHECK (place IS NULL OR length(btrim(place)) BETWEEN 1 AND 200),
  event_item_id uuid REFERENCES calendar_events (item_id) ON DELETE SET NULL,
  occurrence_start timestamptz,
  context_id text REFERENCES contexts (id) ON DELETE SET NULL,
  -- Le motif tel qu'Alex l'écrit (jamais déduit d'un lieu).
  reason text CHECK (reason IS NULL OR length(btrim(reason)) BETWEEN 1 AND 200),
  -- Note privée : reste dans SYLAS, ne part jamais vers iCloud.
  note text CHECK (note IS NULL OR length(note) <= 2000),
  source text NOT NULL DEFAULT 'manual' CHECK (source IN ('manual', 'agenda')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  -- Un événement se désigne toujours par son occurrence ; s'il disparaît, la rencontre reste (lieu, date).
  CHECK (event_item_id IS NULL OR occurrence_start IS NOT NULL)
);
CREATE INDEX crm_encounters_when ON crm_encounters (occurred_at DESC);
CREATE INDEX crm_encounters_event ON crm_encounters (event_item_id, occurrence_start) WHERE event_item_id IS NOT NULL;
CREATE TRIGGER crm_encounters_updated_at BEFORE UPDATE ON crm_encounters FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Un identifiant propre à chaque présence : la fusion de deux fiches la déplace et son annulation la rend.
CREATE TABLE crm_encounter_people (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  encounter_id uuid NOT NULL REFERENCES crm_encounters (id) ON DELETE CASCADE,
  person_id uuid NOT NULL REFERENCES crm_people (item_id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (encounter_id, person_id)
);
CREATE INDEX crm_encounter_people_person ON crm_encounter_people (person_id);
