-- Lot 03 · CRM perso/pro (docs/cahier-des-charges/crm.md, src/domains/crm,
-- ADR 0023 « Contacts iCloud dans les deux sens »).
--
-- Une personne est un élément (items, kind person) : nom affiché dans
-- items.title, « fonction · organisation » dans items.summary, le reste ici.
-- Elle vient des contacts iCloud (CardDAV) ou n'existe que dans SYLAS. Pour
-- une personne d'iCloud, la vCard est gardée telle quelle : SYLAS ne réécrit
-- que les propriétés qu'il gère (nom, organisation, fonction, adresses mail,
-- téléphones, anniversaire, note) et rend le reste intact (photo, adresses
-- postales, libellés d'Apple…). Les changements faits dans SYLAS partent vers
-- iCloud par une boîte d'envoi avec contrôle de version (ETag), comme
-- l'agenda (ADR 0014) : une modification faite entre-temps sur l'iPhone n'est
-- jamais écrasée en silence.
--
-- Ce qui est propre au CRM (étiquettes, importance, rythme de relance, idées
-- cadeaux, champs libres, relations, notes d'échanges) ne part JAMAIS vers iCloud.

-- Carnets d'adresses d'un compte CardDAV (iCloud n'en a qu'un : « Card »).
CREATE TABLE crm_address_books (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  connector_id text NOT NULL REFERENCES connectors (id) ON DELETE CASCADE,
  -- Adresse de la collection CardDAV, terminée par « / ».
  remote_url text NOT NULL,
  display_name text NOT NULL CHECK (length(trim(display_name)) BETWEEN 1 AND 120),
  sync_enabled boolean NOT NULL DEFAULT true,
  writable boolean NOT NULL DEFAULT true,
  -- Carnet où SYLAS crée les nouvelles personnes.
  is_default boolean NOT NULL DEFAULT false,
  -- Jeton de version de la collection (getctag) : inchangé = rien à relire.
  ctag text,
  last_synced_at timestamptz,
  -- Carnet disparu chez la source : ses personnes redeviennent « locales », rien n'est perdu.
  removed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (connector_id, remote_url),
  CHECK (NOT is_default OR writable)
);
CREATE UNIQUE INDEX crm_address_books_single_default ON crm_address_books ((true)) WHERE is_default AND removed_at IS NULL;
CREATE TRIGGER crm_address_books_updated_at BEFORE UPDATE ON crm_address_books
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE crm_people (
  item_id uuid PRIMARY KEY REFERENCES items (id) ON DELETE CASCADE,
  given_name text CHECK (given_name IS NULL OR length(given_name) <= 200),
  family_name text CHECK (family_name IS NULL OR length(family_name) <= 200),
  organization text CHECK (organization IS NULL OR length(organization) <= 200),
  job_title text CHECK (job_title IS NULL OR length(job_title) <= 200),
  -- Adresses mail et numéros, dans l'ordre de la fiche : [{ "label": "travail", "value": "…" }].
  emails jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(emails) = 'array'),
  phones jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(phones) = 'array'),
  -- Anniversaire : jour et mois, et l'année seulement si elle est connue.
  birthday_month smallint CHECK (birthday_month BETWEEN 1 AND 12),
  birthday_day smallint CHECK (birthday_day BETWEEN 1 AND 31),
  birth_year smallint CHECK (birth_year BETWEEN 1850 AND 2200),
  -- Note de la fiche iCloud (synchronisée).
  notes text CHECK (notes IS NULL OR length(notes) <= 5000),

  -- Propre au CRM, jamais envoyé à iCloud.
  tags text[] NOT NULL DEFAULT '{}',
  important boolean NOT NULL DEFAULT false,
  -- « Sans nouvelles depuis… » : la règle « Relances CRM » propose de reprendre contact après ce délai.
  keep_in_touch_days integer CHECK (keep_in_touch_days BETWEEN 7 AND 730),
  gift_ideas text CHECK (gift_ideas IS NULL OR length(gift_ideas) <= 2000),
  -- Champs libres : [{ "label": "Prénom des enfants", "value": "…" }].
  custom_fields jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(custom_fields) = 'array'),
  -- Dernier échange passé (mail, rendez-vous, note), recalculé à chaque nouvel échange.
  last_interaction_at timestamptz,
  -- Historique reconstruit pour ces adresses (null = à refaire : nouvelle personne ou adresses changées).
  interactions_indexed_at timestamptz,

  -- Copie iCloud. Carnet absent = personne qui n'existe que dans SYLAS (sync_state « local »).
  address_book_id uuid REFERENCES crm_address_books (id) ON DELETE SET NULL,
  href text,
  uid text,
  etag text,
  -- vCard complète telle que reçue (ou à envoyer).
  vcard text CHECK (vcard IS NULL OR length(vcard) <= 2000000),
  sync_state text NOT NULL DEFAULT 'local'
    CHECK (sync_state IN ('local', 'synced', 'pending_create', 'pending_update', 'pending_delete')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (address_book_id, href),
  CHECK (sync_state = 'local' OR (href IS NOT NULL AND vcard IS NOT NULL)),
  CHECK (birth_year IS NULL OR birthday_month IS NOT NULL),
  CHECK ((birthday_month IS NULL) = (birthday_day IS NULL))
);
CREATE INDEX crm_people_birthday ON crm_people (birthday_month, birthday_day) WHERE birthday_month IS NOT NULL;
CREATE INDEX crm_people_tags ON crm_people USING gin (tags);
CREATE INDEX crm_people_pending ON crm_people (sync_state) WHERE sync_state NOT IN ('local', 'synced');
CREATE INDEX crm_people_to_index ON crm_people (item_id) WHERE interactions_indexed_at IS NULL;
CREATE TRIGGER crm_people_updated_at BEFORE UPDATE ON crm_people
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Adresses mail des personnes, en minuscules : rattache un mail ou un invité
-- d'agenda à une personne. Tenue à jour par le code à chaque changement d'adresses.
CREATE TABLE crm_emails (
  email text NOT NULL CHECK (email = lower(email) AND position('@' IN email) > 1 AND length(email) <= 320),
  person_item_id uuid NOT NULL REFERENCES crm_people (item_id) ON DELETE CASCADE,
  PRIMARY KEY (email, person_item_id)
);
CREATE INDEX crm_emails_person ON crm_emails (person_item_id);

-- Organisations (élément organization : nom dans items.title). Une personne
-- dont la fiche porte ce nom d'organisation y est reliée (lien member_of).
CREATE TABLE crm_organizations (
  item_id uuid PRIMARY KEY REFERENCES items (id) ON DELETE CASCADE,
  -- Nom réduit (minuscules, sans accents ni espaces doublés) : « Tigerstorm ASBL » = « tigerstorm asbl ».
  match_name text NOT NULL UNIQUE CHECK (length(match_name) BETWEEN 1 AND 200),
  website text CHECK (website IS NULL OR (website ~ '^https?://' AND length(website) <= 500)),
  -- Domaine des adresses mail de l'organisation (ex. tigerstorm.be).
  email_domain text CHECK (email_domain IS NULL OR email_domain ~ '^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$'),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER crm_organizations_updated_at BEFORE UPDATE ON crm_organizations
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Relations entre deux personnes (« frère », « coach », « partenaire »…), une
-- ligne par paire, lue pareil depuis les deux fiches.
CREATE TABLE crm_relationships (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  person_item_id uuid NOT NULL REFERENCES crm_people (item_id) ON DELETE CASCADE,
  other_item_id uuid NOT NULL REFERENCES crm_people (item_id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('famille', 'partenaire', 'ami', 'collegue', 'client', 'autre')),
  label text CHECK (label IS NULL OR length(trim(label)) BETWEEN 1 AND 60),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (person_item_id <> other_item_id)
);
CREATE UNIQUE INDEX crm_relationships_pair ON crm_relationships (least(person_item_id, other_item_id), greatest(person_item_id, other_item_id));
CREATE INDEX crm_relationships_other ON crm_relationships (other_item_id);

-- Historique des échanges : mails et rendez-vous repérés automatiquement
-- (règle « Historique des échanges »), notes d'Alex (appel, rencontre, message).
CREATE TABLE crm_interactions (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  person_item_id uuid NOT NULL REFERENCES crm_people (item_id) ON DELETE CASCADE,
  occurred_at timestamptz NOT NULL,
  kind text NOT NULL CHECK (kind IN ('mail_received', 'mail_sent', 'meeting', 'call', 'message', 'note')),
  -- Élément d'origine (mail, événement) d'un échange repéré automatiquement.
  source_item_id uuid REFERENCES items (id) ON DELETE CASCADE,
  -- Ce qu'Alex a noté (échange ajouté à la main).
  note text CHECK (note IS NULL OR length(note) <= 2000),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (source_item_id IS NOT NULL OR note IS NOT NULL)
);
CREATE UNIQUE INDEX crm_interactions_source ON crm_interactions (person_item_id, source_item_id) WHERE source_item_id IS NOT NULL;
CREATE INDEX crm_interactions_person ON crm_interactions (person_item_id, occurred_at DESC);

-- Boîte d'envoi vers iCloud. Une seule opération en attente par personne :
-- plusieurs modifications avant l'envoi se fusionnent (src/domains/crm/people.ts).
CREATE TABLE crm_contact_outbox (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  person_item_id uuid NOT NULL REFERENCES items (id) ON DELETE CASCADE,
  connector_id text NOT NULL REFERENCES connectors (id) ON DELETE CASCADE,
  operation text NOT NULL CHECK (operation IN ('create', 'update', 'delete')),
  address_book_url text NOT NULL,
  href text NOT NULL,
  -- vCard à écrire (absente pour une suppression).
  vcard text,
  -- Version de la source sur laquelle la modification a été faite (If-Match).
  base_etag text,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'done', 'conflict', 'failed')),
  attempts integer NOT NULL DEFAULT 0,
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  last_error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  processed_at timestamptz,
  CHECK ((operation = 'delete') = (vcard IS NULL))
);
CREATE UNIQUE INDEX crm_contact_outbox_one_pending ON crm_contact_outbox (person_item_id) WHERE status = 'pending';
CREATE INDEX crm_contact_outbox_due ON crm_contact_outbox (connector_id, next_attempt_at) WHERE status = 'pending';
CREATE TRIGGER crm_contact_outbox_updated_at BEFORE UPDATE ON crm_contact_outbox
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
