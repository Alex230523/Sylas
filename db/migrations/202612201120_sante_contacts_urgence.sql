-- Plan unique 36 : contacts d'urgence de la Santé, reliés aux fiches du CRM.
--
-- La relation (« cette personne est un contact d'urgence d'Alex », son lien
-- familial, le numéro choisi) appartient à la Santé : tout est dans un JSON
-- chiffré propre à la ligne (`health:emergency:<id>:data`), identifiant de la
-- fiche compris. Aucune clé étrangère vers le CRM : une clé en clair dirait,
-- à qui lit la base, quelles fiches sont des contacts d'urgence. Une fusion
-- ou une suppression côté CRM se résout donc à la lecture, dans la zone santé.
--
-- Le texte libre `emergencyContacts` de la fiche de base reste tel quel
-- (JSON chiffré de `health_profile`) : cette migration n'y touche pas.
CREATE TABLE health_emergency_contacts (
  id uuid PRIMARY KEY,
  -- Ordre d'appel, à partir de 1 ; différé pour permuter deux lignes dans une transaction.
  position integer NOT NULL CHECK (position >= 1),
  data_enc text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT health_emergency_contacts_position UNIQUE (position) DEFERRABLE INITIALLY DEFERRED
);
