-- Communication V7, étape 02 (C1, C7, C8, C10–C12, M5, M8) : identités et liens du carnet.
--
-- Ce que le carnet ne savait pas dire jusqu'ici, sans rien changer à ce qu'il dit déjà :
--   - le rôle d'une personne pour Alex, projet par projet, daté (une même personne : joueuse pour Tigerstorm,
--     amie hors projet) ;
--   - des liens ORIENTÉS et datés entre deux personnes, ou avec une « mention » qui n'a pas de fiche
--     (« la mère de Camille ») : un seul enregistrement se lit dans les deux sens ;
--   - les identités d'une personne sur les plateformes (LinkedIn, Instagram, WhatsApp…) ;
--   - ses affiliations datées à des organisations, et les organisations reliées à un projet (« suivies ») ;
--   - pour un événement, occurrence par occurrence : la réponse à l'invitation, la présence effective et la
--     rencontre, trois informations distinctes (une invitation acceptée n'est jamais une rencontre) ;
--   - le référentiel des 22 catégories de la communication, commun à Mails et Messages.
--
-- Chaque donnée déduite garde sa provenance (`source`), sa date d'observation et son état de validation.
-- Rien de tout cela ne part vers iCloud : aucune de ces tables n'entre dans la vCard ni dans la boîte d'envoi.
--
-- Migration additive et idempotente : nouvelles tables, catalogues initiaux insérés avec ON CONFLICT DO NOTHING,
-- reprises (affiliations depuis le champ Organisation, catégories des mails déjà triés) qui ne dupliquent rien
-- si elles sont rejouées. `crm_relationships` (liens non orientés d'avant) n'est pas touchée : ses liens restent
-- lus tels quels, sans qu'on leur invente un sens. Retour en arrière : l'ancien code ignore ces tables.

-- ── Catalogue des types de relation (M8, C10) ────────────────────────────────────────────────
CREATE TABLE crm_relation_types (
  id text PRIMARY KEY CHECK (id ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND length(id) <= 60),
  family text NOT NULL CHECK (family IN ('famille', 'personnelle', 'professionnelle', 'commerciale', 'associative', 'sportive', 'academique', 'reseau', 'administrative')),
  label text NOT NULL CHECK (length(trim(label)) BETWEEN 1 AND 60),
  -- Lien orienté : le type lu de l'autre côté (« parent » ↔ « enfant ») ; NULL et `is_symmetric` pour « ami ».
  reverse_id text REFERENCES crm_relation_types (id) DEFERRABLE INITIALLY DEFERRED,
  is_symmetric boolean NOT NULL DEFAULT true,
  builtin boolean NOT NULL DEFAULT false,
  position integer NOT NULL DEFAULT 0,
  archived_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (is_symmetric = (reverse_id IS NULL))
);
CREATE UNIQUE INDEX crm_relation_types_label ON crm_relation_types (family, lower(label)) WHERE archived_at IS NULL;

INSERT INTO crm_relation_types (id, family, label, reverse_id, is_symmetric, builtin, position) VALUES
  ('parent', 'famille', 'Parent', 'enfant', false, true, 10),
  ('enfant', 'famille', 'Enfant', 'parent', false, true, 11),
  ('grand-parent', 'famille', 'Grand-parent', 'petit-enfant', false, true, 12),
  ('petit-enfant', 'famille', 'Petit-enfant', 'grand-parent', false, true, 13),
  ('oncle-tante', 'famille', 'Oncle ou tante', 'neveu-niece', false, true, 14),
  ('neveu-niece', 'famille', 'Neveu ou nièce', 'oncle-tante', false, true, 15),
  ('frere-soeur', 'famille', 'Frère ou sœur', NULL, true, true, 16),
  ('cousin', 'famille', 'Cousin ou cousine', NULL, true, true, 17),
  ('partenaire-vie', 'personnelle', 'Partenaire', NULL, true, true, 20),
  ('famille', 'personnelle', 'Famille', NULL, true, true, 21),
  ('ami-proche', 'personnelle', 'Ami proche', NULL, true, true, 22),
  ('ami', 'personnelle', 'Ami', NULL, true, true, 23),
  ('connaissance', 'personnelle', 'Connaissance', NULL, true, true, 24),
  ('voisin', 'personnelle', 'Voisin', NULL, true, true, 25),
  ('collegue', 'professionnelle', 'Collègue', NULL, true, true, 30),
  ('responsable', 'professionnelle', 'Responsable', 'employe', false, true, 31),
  ('employe', 'professionnelle', 'Employé', 'responsable', false, true, 32),
  ('collaborateur', 'professionnelle', 'Collaborateur', NULL, true, true, 33),
  ('ancien-collegue', 'professionnelle', 'Ancien collègue', NULL, true, true, 34),
  ('client', 'commerciale', 'Client', NULL, true, true, 40),
  ('prospect', 'commerciale', 'Prospect', NULL, true, true, 41),
  ('fournisseur', 'commerciale', 'Fournisseur', NULL, true, true, 42),
  ('prestataire', 'commerciale', 'Prestataire', NULL, true, true, 43),
  ('partenaire', 'commerciale', 'Partenaire', NULL, true, true, 44),
  ('administrateur', 'associative', 'Administrateur', NULL, true, true, 50),
  ('benevole', 'associative', 'Bénévole', NULL, true, true, 51),
  ('membre', 'associative', 'Membre', NULL, true, true, 52),
  ('sponsor', 'associative', 'Sponsor', NULL, true, true, 53),
  ('donateur', 'associative', 'Donateur', NULL, true, true, 54),
  ('joueur', 'sportive', 'Joueur', NULL, true, true, 60),
  ('coach', 'sportive', 'Coach', NULL, true, true, 61),
  ('parent-joueur', 'sportive', 'Parent de joueur', NULL, true, true, 62),
  ('arbitre', 'sportive', 'Arbitre', NULL, true, true, 63),
  ('federation', 'sportive', 'Fédération', NULL, true, true, 64),
  ('promoteur', 'academique', 'Promoteur', NULL, true, true, 70),
  ('professeur', 'academique', 'Professeur', NULL, true, true, 71),
  ('chercheur', 'academique', 'Chercheur', NULL, true, true, 72),
  ('etudiant', 'academique', 'Étudiant', NULL, true, true, 73),
  ('collaborateur-scientifique', 'academique', 'Collaborateur scientifique', NULL, true, true, 74),
  ('mentor', 'reseau', 'Mentor', NULL, true, true, 80),
  ('recruteur', 'reseau', 'Recruteur', NULL, true, true, 81),
  ('contact-institutionnel', 'reseau', 'Contact institutionnel', NULL, true, true, 82),
  ('contact-politique', 'reseau', 'Contact politique', NULL, true, true, 83),
  ('banque', 'administrative', 'Banque', NULL, true, true, 90),
  ('assurance', 'administrative', 'Assurance', NULL, true, true, 91),
  ('administration', 'administrative', 'Administration', NULL, true, true, 92),
  ('comptable', 'administrative', 'Comptable', NULL, true, true, 93),
  ('proprietaire', 'administrative', 'Propriétaire', NULL, true, true, 94),
  ('locataire', 'administrative', 'Locataire', NULL, true, true, 95)
ON CONFLICT (id) DO NOTHING;

-- ── Mentions : une personne connue par un libellé seulement (« mère de Camille ») ──────────────────
-- Ni dans iCloud, ni dans l'annuaire, ni dans les destinataires proposés. Rattachée à une fiche après validation.
CREATE TABLE crm_mentions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  label text NOT NULL CHECK (length(trim(label)) BETWEEN 1 AND 120),
  note text CHECK (note IS NULL OR length(note) <= 1000),
  -- Fiche à laquelle la mention a été rattachée (ses liens suivent).
  person_item_id uuid REFERENCES crm_people (item_id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Provenance commune : qui a établi la donnée, et si Alex l'a validée.
-- source : manual (Alex), icloud, mail, message, calendar, import, suggestion.

-- ── Rôle d'une personne pour Alex, par projet (M8) ───────────────────────────────────────────
CREATE TABLE crm_person_roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  person_item_id uuid NOT NULL REFERENCES crm_people (item_id) ON DELETE CASCADE,
  type_id text NOT NULL REFERENCES crm_relation_types (id),
  -- Projet concerné (une casquette-projet) ; NULL = relation personnelle, hors projet.
  context_id text REFERENCES contexts (id) ON DELETE CASCADE,
  started_on date,
  ended_on date,
  source text NOT NULL DEFAULT 'manual' CHECK (source IN ('manual', 'icloud', 'mail', 'message', 'calendar', 'import', 'suggestion')),
  validation text NOT NULL DEFAULT 'validated' CHECK (validation IN ('validated', 'suggested', 'rejected')),
  observed_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (ended_on IS NULL OR started_on IS NULL OR ended_on >= started_on)
);
CREATE UNIQUE INDEX crm_person_roles_current ON crm_person_roles (person_item_id, type_id, coalesce(context_id, '')) WHERE ended_on IS NULL;

-- ── Liens orientés entre personnes ou mentions (C10) ──────────────────────────────────────────
-- « Camille est la mère de Lou » : from = Camille, type = parent, to = Lou. Lu depuis Lou, c'est le type
-- inverse (« enfant »), sans second enregistrement. Plusieurs contextes et périodes pour une même paire.
CREATE TABLE crm_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  from_person_id uuid REFERENCES crm_people (item_id) ON DELETE CASCADE,
  from_mention_id uuid REFERENCES crm_mentions (id) ON DELETE CASCADE,
  to_person_id uuid REFERENCES crm_people (item_id) ON DELETE CASCADE,
  to_mention_id uuid REFERENCES crm_mentions (id) ON DELETE CASCADE,
  type_id text NOT NULL REFERENCES crm_relation_types (id),
  context_id text REFERENCES contexts (id) ON DELETE SET NULL,
  started_on date,
  ended_on date,
  note text CHECK (note IS NULL OR length(note) <= 500),
  source text NOT NULL DEFAULT 'manual' CHECK (source IN ('manual', 'icloud', 'mail', 'message', 'calendar', 'import', 'suggestion')),
  -- Une suggestion (tirée d'un échange, d'une présentation) attend toujours une validation.
  validation text NOT NULL DEFAULT 'validated' CHECK (validation IN ('validated', 'suggested', 'rejected')),
  observed_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (num_nonnulls(from_person_id, from_mention_id) = 1 AND num_nonnulls(to_person_id, to_mention_id) = 1),
  CHECK (from_person_id IS DISTINCT FROM to_person_id OR from_person_id IS NULL),
  CHECK (from_mention_id IS DISTINCT FROM to_mention_id OR from_mention_id IS NULL),
  CHECK (ended_on IS NULL OR started_on IS NULL OR ended_on >= started_on)
);
CREATE INDEX crm_links_from_person ON crm_links (from_person_id) WHERE from_person_id IS NOT NULL;
CREATE INDEX crm_links_to_person ON crm_links (to_person_id) WHERE to_person_id IS NOT NULL;

-- ── Identités d'une personne sur les plateformes (C4, M8) ─────────────────────────────────────
CREATE TABLE crm_identities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  person_item_id uuid NOT NULL REFERENCES crm_people (item_id) ON DELETE CASCADE,
  platform text NOT NULL CHECK (platform IN ('linkedin', 'instagram', 'facebook', 'whatsapp', 'messenger', 'slack', 'teams', 'x', 'tiktok', 'snapchat', 'discord', 'telegram', 'strava')),
  -- Pseudonyme, numéro ou adresse du profil, tel que la plateforme l'écrit.
  value text NOT NULL CHECK (length(trim(value)) BETWEEN 1 AND 500),
  label text CHECK (label IS NULL OR length(label) <= 60),
  is_primary boolean NOT NULL DEFAULT false,
  source text NOT NULL DEFAULT 'manual' CHECK (source IN ('manual', 'icloud', 'mail', 'message', 'calendar', 'import', 'suggestion')),
  validation text NOT NULL DEFAULT 'validated' CHECK (validation IN ('validated', 'suggested', 'rejected')),
  observed_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX crm_identities_value ON crm_identities (person_item_id, platform, lower(value));
CREATE INDEX crm_identities_lookup ON crm_identities (platform, lower(value));

-- ── Affiliations datées à une organisation (C7) ───────────────────────────────────────────────
CREATE TABLE crm_affiliations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  person_item_id uuid NOT NULL REFERENCES crm_people (item_id) ON DELETE CASCADE,
  organization_item_id uuid NOT NULL REFERENCES crm_organizations (item_id) ON DELETE CASCADE,
  role text CHECK (role IS NULL OR length(role) <= 120),
  team text CHECK (team IS NULL OR length(team) <= 120),
  started_on date,
  ended_on date,
  -- current : en cours ; past : terminée (gardée) ; unconfirmed : vue quelque part, pas confirmée.
  status text NOT NULL DEFAULT 'current' CHECK (status IN ('current', 'past', 'unconfirmed')),
  source text NOT NULL DEFAULT 'manual' CHECK (source IN ('manual', 'icloud', 'mail', 'message', 'calendar', 'import', 'suggestion')),
  validation text NOT NULL DEFAULT 'validated' CHECK (validation IN ('validated', 'suggested', 'rejected')),
  observed_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (ended_on IS NULL OR started_on IS NULL OR ended_on >= started_on)
);
CREATE UNIQUE INDEX crm_affiliations_open ON crm_affiliations (person_item_id, organization_item_id) WHERE status <> 'past';

-- Reprise : chaque personne rattachée à une organisation par son champ Organisation (lien `member_of`)
-- reçoit une affiliation en cours, avec sa fonction. Rejouée, elle n'ajoute rien.
INSERT INTO crm_affiliations (person_item_id, organization_item_id, role, status, source, observed_at)
SELECT p.item_id, o.item_id, nullif(trim(p.job_title), ''), 'current', 'icloud', l.created_at
  FROM item_links l
  JOIN crm_people p ON p.item_id = l.from_item_id
  JOIN crm_organizations o ON o.item_id = l.to_item_id
 WHERE l.relation = 'member_of'
ON CONFLICT DO NOTHING;

-- ── Organisations reliées à un projet (C7) : ce sont elles, les organisations « suivies » ─────────
CREATE TABLE crm_organization_projects (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_item_id uuid NOT NULL REFERENCES crm_organizations (item_id) ON DELETE CASCADE,
  context_id text NOT NULL REFERENCES contexts (id) ON DELETE CASCADE,
  -- Ce que l'organisation est POUR le projet.
  relation text NOT NULL CHECK (relation IN ('partenaire', 'fournisseur', 'sponsor', 'organisme-subsidiant', 'financeur', 'donateur', 'client', 'prospect', 'prestataire', 'membre', 'administrateur', 'employeur', 'candidature', 'autre')),
  label text CHECK (label IS NULL OR length(label) <= 60),
  -- Interlocuteur principal pour ce projet.
  contact_person_id uuid REFERENCES crm_people (item_id) ON DELETE SET NULL,
  started_on date,
  ended_on date,
  source text NOT NULL DEFAULT 'manual' CHECK (source IN ('manual', 'icloud', 'mail', 'message', 'calendar', 'import', 'suggestion')),
  validation text NOT NULL DEFAULT 'validated' CHECK (validation IN ('validated', 'suggested', 'rejected')),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (ended_on IS NULL OR started_on IS NULL OR ended_on >= started_on)
);
CREATE UNIQUE INDEX crm_organization_projects_open ON crm_organization_projects (organization_item_id, context_id, relation) WHERE ended_on IS NULL;

-- Lien entre deux organisations (maison mère, filiale, partenariat), daté et justifié.
CREATE TABLE crm_organization_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  from_organization_id uuid NOT NULL REFERENCES crm_organizations (item_id) ON DELETE CASCADE,
  to_organization_id uuid NOT NULL REFERENCES crm_organizations (item_id) ON DELETE CASCADE,
  -- from est la maison mère de to ; « partenariat » se lit dans les deux sens.
  kind text NOT NULL CHECK (kind IN ('maison-mere', 'partenariat', 'membre', 'autre')),
  started_on date,
  ended_on date,
  evidence text CHECK (evidence IS NULL OR length(evidence) <= 500),
  source text NOT NULL DEFAULT 'manual' CHECK (source IN ('manual', 'icloud', 'mail', 'message', 'calendar', 'import', 'suggestion')),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (from_organization_id <> to_organization_id)
);

-- ── Participants d'un événement, occurrence par occurrence (C8) ───────────────────────────────
-- Trois informations indépendantes. La rencontre suppose une présence sur place : un appel vidéo reste un
-- échange à distance. Rien n'est écrit chez le fournisseur du calendrier : ni réponse ni invité.
CREATE TABLE calendar_participants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_item_id uuid NOT NULL REFERENCES calendar_events (item_id) ON DELETE CASCADE,
  -- Début de l'occurrence concernée : une série récurrente n'est jamais marquée en entier.
  occurrence_start timestamptz NOT NULL,
  person_item_id uuid REFERENCES crm_people (item_id) ON DELETE CASCADE,
  mention_id uuid REFERENCES crm_mentions (id) ON DELETE CASCADE,
  invitation text NOT NULL DEFAULT 'none' CHECK (invitation IN ('none', 'invited', 'accepted', 'declined', 'tentative', 'no_reply')),
  presence text NOT NULL DEFAULT 'unknown' CHECK (presence IN ('unknown', 'suggested', 'onsite', 'remote', 'absent')),
  met text NOT NULL DEFAULT 'unknown' CHECK (met IN ('unknown', 'met', 'not_met')),
  source text NOT NULL DEFAULT 'manual' CHECK (source IN ('manual', 'icloud', 'mail', 'message', 'calendar', 'import', 'suggestion')),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (num_nonnulls(person_item_id, mention_id) = 1),
  CHECK (met <> 'met' OR presence = 'onsite')
);
CREATE UNIQUE INDEX calendar_participants_person ON calendar_participants (event_item_id, occurrence_start, person_item_id) WHERE person_item_id IS NOT NULL;
CREATE UNIQUE INDEX calendar_participants_mention ON calendar_participants (event_item_id, occurrence_start, mention_id) WHERE mention_id IS NOT NULL;
CREATE INDEX calendar_participants_by_person ON calendar_participants (person_item_id, occurrence_start DESC) WHERE person_item_id IS NOT NULL;
CREATE TRIGGER calendar_participants_updated_at BEFORE UPDATE ON calendar_participants FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ── Les 22 catégories de la communication (M5, MSG5), un seul référentiel pour Mails et Messages ──
-- Les catégories de la vie privée reprennent les identifiants des catégories du calendrier (plan unique 01).
CREATE TABLE communication_categories (
  id text PRIMARY KEY CHECK (id ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  label text NOT NULL CHECK (length(trim(label)) BETWEEN 1 AND 60),
  section text NOT NULL CHECK (section IN ('achats', 'gestion', 'travail', 'publications', 'vie-privee')),
  position integer NOT NULL
);
INSERT INTO communication_categories (id, label, section, position) VALUES
  ('factures', 'Factures', 'achats', 1),
  ('commandes-colis', 'Commandes et colis', 'achats', 2),
  ('billets-reservations', 'Billets et réservations', 'achats', 3),
  ('abonnements', 'Abonnements', 'achats', 4),
  ('administratif', 'Administratif', 'gestion', 5),
  ('banques-placements', 'Banques et placements', 'gestion', 6),
  ('assurances', 'Assurances', 'gestion', 7),
  ('sante', 'Santé', 'gestion', 8),
  ('securite-codes', 'Sécurité et codes', 'gestion', 9),
  ('candidatures', 'Candidatures', 'travail', 10),
  ('etudes-recherche', 'Études et recherche', 'travail', 11),
  ('subsides-sponsoring', 'Subsides et sponsoring', 'travail', 12),
  ('invitations-evenements', 'Invitations et événements', 'travail', 13),
  ('newsletters', 'Newsletters', 'publications', 14),
  ('promotions', 'Promotions', 'publications', 15),
  ('notifications-plateformes', 'Notifications de plateformes', 'publications', 16),
  ('famille', 'Famille', 'vie-privee', 17),
  ('amis', 'Amis', 'vie-privee', 18),
  ('couple', 'Couple', 'vie-privee', 19),
  ('foyer', 'Foyer', 'vie-privee', 20),
  ('vacances', 'Vacances', 'vie-privee', 21),
  ('sport', 'Sport', 'vie-privee', 22)
ON CONFLICT (id) DO NOTHING;

-- Catégories d'un mail (vue transversale : rien n'est déplacé chez le fournisseur). Plusieurs par mail.
CREATE TABLE mail_categories (
  mail_item_id uuid NOT NULL REFERENCES mail_messages (item_id) ON DELETE CASCADE,
  category_id text NOT NULL REFERENCES communication_categories (id),
  -- manual : Alex ; rule : règle d'adresse ou de domaine ; triage : type du tri existant ; ai : proposée.
  source text NOT NULL CHECK (source IN ('manual', 'rule', 'triage', 'ai')),
  validation text NOT NULL DEFAULT 'validated' CHECK (validation IN ('validated', 'suggested', 'rejected')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (mail_item_id, category_id)
);

-- Reprise : les quatre vues existantes (Factures, Billets, Commandes, Newsletters) deviennent des catégories.
INSERT INTO mail_categories (mail_item_id, category_id, source)
SELECT item_id, CASE type WHEN 'facture' THEN 'factures' WHEN 'billet' THEN 'billets-reservations'
                          WHEN 'commande' THEN 'commandes-colis' ELSE 'newsletters' END, 'triage'
  FROM mail_triage WHERE type IN ('facture', 'billet', 'commande', 'newsletter')
ON CONFLICT DO NOTHING;
