-- 202612231708_contacts_relations_cadeaux.sql
-- Pourquoi cette migration : Communication V7, étape 10C (C12). Relations à entretenir (le rythme reste dans
-- crm_people.keep_in_touch_days : sans lui, aucun rappel), cadeaux reliés à une dépense existante, historique des
-- changements étendu aux modifications à la main et à iCloud, objectif privé d'un rendez-vous à préparer.
-- Additive ; rien ne part vers iCloud ni vers le calendrier.
-- Rappel : ne plus jamais modifier ce fichier une fois appliqué (ni le renommer une fois sur main).

CREATE TABLE crm_person_reminders (
  person_id uuid PRIMARY KEY REFERENCES crm_people (item_id) ON DELETE CASCADE,
  -- Ce qui remet le compteur à zéro : un échange, une rencontre confirmée, ou n'importe quel contact.
  reset_on text NOT NULL DEFAULT 'any' CHECK (reset_on IN ('any', 'exchange', 'encounter')),
  reason text CHECK (reason IS NULL OR length(btrim(reason)) BETWEEN 1 AND 200),
  activated_on date,
  snoozed_until date,
  paused_on date,
  -- « Pas pour cette personne » : le rythme proposé ne revient plus.
  dismissed_at timestamptz,
  -- Jours avant l'anniversaire pour préparer un cadeau ; NULL : le délai habituel, 0 : jamais.
  gift_lead_days smallint CHECK (gift_lead_days BETWEEN 0 AND 120),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER crm_person_reminders_updated_at BEFORE UPDATE ON crm_person_reminders
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE crm_gifts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  person_id uuid NOT NULL REFERENCES crm_people (item_id) ON DELETE CASCADE,
  title text NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 200),
  occasion text NOT NULL DEFAULT 'birthday' CHECK (occasion IN ('birthday', 'christmas', 'other')),
  target_date date,
  budget_cents integer CHECK (budget_cents BETWEEN 0 AND 100000000),
  status text NOT NULL DEFAULT 'idea' CHECK (status IN ('idea', 'bought', 'given')),
  given_on date,
  shared boolean NOT NULL DEFAULT false,
  note text CHECK (note IS NULL OR length(note) <= 1000),
  -- Une dépense DÉJÀ relevée dans Finances : la relier n'en crée jamais une seconde.
  expense_item_id uuid REFERENCES finance_transactions (item_id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (given_on IS NULL OR status = 'given')
);
CREATE INDEX crm_gifts_person ON crm_gifts (person_id, created_at DESC);
CREATE TRIGGER crm_gifts_updated_at BEFORE UPDATE ON crm_gifts FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE crm_gift_contributions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  gift_id uuid NOT NULL REFERENCES crm_gifts (id) ON DELETE CASCADE,
  name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 120),
  amount_cents integer NOT NULL CHECK (amount_cents BETWEEN 1 AND 100000000),
  paid boolean NOT NULL DEFAULT false,
  -- Privée : jamais dans le récapitulatif à partager, qui dit seulement qu'il n'est pas complet.
  private boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX crm_gift_contributions_gift ON crm_gift_contributions (gift_id, created_at);

-- L'historique d'une fiche : modifications à la main, reçues d'iCloud, et faits notés (diplôme, fonction, déménagement).
ALTER TABLE crm_field_changes
  DROP CONSTRAINT crm_field_changes_field_check,
  DROP CONSTRAINT crm_field_changes_source_check,
  DROP CONSTRAINT crm_field_changes_origin_check,
  ADD CONSTRAINT crm_field_changes_field_check CHECK (field IN ('given_name', 'family_name', 'organization', 'job_title', 'emails', 'phones',
    'addresses', 'association', 'diploma', 'move')),
  ADD CONSTRAINT crm_field_changes_source_check CHECK (source IN ('mail', 'affiliation', 'queue', 'manual', 'icloud')),
  ADD CONSTRAINT crm_field_changes_origin_check CHECK (origin IN ('auto', 'confirmed', 'corrected', 'noted')),
  -- La date du fait, distincte de celle où SYLAS l'a appris (created_at) ; NULL : pas connue.
  ADD COLUMN fact_on date,
  -- Une adresse postale n'est jamais gardée ici, ni l'ancienne ni la nouvelle.
  ADD CONSTRAINT crm_field_changes_no_address CHECK (field NOT IN ('addresses', 'move') OR (old_value IS NULL AND new_value IS NULL));

-- L'objectif privé d'UNE occurrence : jamais écrit dans l'événement ni envoyé aux invités.
CREATE TABLE calendar_preparations (
  event_item_id uuid NOT NULL REFERENCES calendar_events (item_id) ON DELETE CASCADE,
  occurrence_start timestamptz NOT NULL,
  objective text NOT NULL CHECK (length(btrim(objective)) BETWEEN 1 AND 1000),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (event_item_id, occurrence_start)
);
