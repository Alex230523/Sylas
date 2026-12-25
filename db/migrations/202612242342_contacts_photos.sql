-- 202612242342_contacts_photos.sql
-- Pourquoi cette migration : Communication V7, étape 14B (C4, champ 3). La photo d'une personne : celle qu'Alex choisit
-- dans SYLAS, sinon celle de sa fiche iCloud quand la vCard la contient. Rien ne part vers iCloud.
-- Rappel : ne plus jamais modifier ce fichier une fois appliqué (ni le renommer une fois sur main).

CREATE TABLE crm_person_photos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  person_item_id uuid NOT NULL REFERENCES crm_people (item_id) ON DELETE CASCADE,
  -- « manual » l'emporte à l'affichage ; la retirer rend celle d'iCloud.
  source text NOT NULL CHECK (source IN ('manual', 'icloud')),
  mime text NOT NULL CHECK (mime IN ('image/jpeg', 'image/png', 'image/webp')),
  bytes bytea NOT NULL CHECK (octet_length(bytes) BETWEEN 1 AND 2097152),
  -- Empreinte des octets : l'adresse de l'image change avec elle.
  digest text NOT NULL CHECK (digest ~ '^[0-9a-f]{16}$'),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (person_item_id, source)
);

-- Les vCards déjà relevées sont relues une fois pour leur photo (relevé suivant), sans rien écrire dans iCloud.
ALTER TABLE crm_people ADD COLUMN photo_read boolean NOT NULL DEFAULT false;
UPDATE crm_people SET photo_read = true WHERE vcard IS NULL;
