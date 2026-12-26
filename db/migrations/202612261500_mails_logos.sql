-- 202612261500_mails_logos.sql
-- Pourquoi cette migration : Communication V7, 11.3 (étape 17C). Une signature peut porter un logo : l'image est gardée une
-- fois, sert à plusieurs signatures, et part à l'intérieur du mail (jamais par une adresse publique).
-- Rappel : ne plus jamais modifier ce fichier une fois appliqué (ni le renommer une fois sur main).

CREATE TABLE mail_logos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  mime text NOT NULL CHECK (mime IN ('image/png', 'image/jpeg')),
  -- L'empreinte de l'image : la même, déposée deux fois, n'est gardée qu'une fois.
  digest text NOT NULL UNIQUE CHECK (digest ~ '^[0-9a-f]{64}$'),
  size_bytes integer NOT NULL CHECK (size_bytes BETWEEN 1 AND 307200),
  -- Chiffré (encryptBytes, contexte mail-logo:<id>).
  content bytea NOT NULL,
  -- La dernière fois qu'une signature l'a pris ou quitté : un logo inutilisé s'efface trente jours après.
  used_at timestamptz NOT NULL DEFAULT now()
);

-- { id, alt, width, href? } ; NULL : pas de logo (toutes les signatures d'avant).
ALTER TABLE mail_signatures ADD COLUMN logo jsonb CHECK (logo IS NULL OR (jsonb_typeof(logo) = 'object' AND logo ? 'id'));
ALTER TABLE mail_drafts ADD COLUMN signature_logo jsonb CHECK (signature_logo IS NULL OR (jsonb_typeof(signature_logo) = 'object' AND signature_logo ? 'id'));
