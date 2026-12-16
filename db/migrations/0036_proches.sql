-- 0036_proches.sql
-- Pourquoi cette migration : SYLAS s'ouvre à cinq proches au plus (ADR 0046,
-- lot 16). L'index « un seul utilisateur » devient « un seul propriétaire »,
-- dans la même migration : il n'y a jamais d'instant où deux propriétaires
-- seraient possibles. Les proches sont invités par Alex (lien à usage
-- unique) ; les espaces qu'il leur ouvre sont listés ici, et la couche
-- d'actions (puis Row-Level Security) s'en sert.
-- Rappel : ne plus jamais modifier ce fichier une fois appliqué.

-- Le rôle d'un compte. Le compte existant est celui d'Alex.
ALTER TABLE "user" ADD COLUMN role text NOT NULL DEFAULT 'member' CHECK (role IN ('owner', 'member'));
UPDATE "user" SET role = 'owner';

DROP INDEX user_single_owner;
CREATE UNIQUE INDEX user_single_owner ON "user" ((true)) WHERE role = 'owner';

-- Le rôle ne vient jamais de la demande : le premier compte est le propriétaire
-- (écran d'installation), tous les suivants sont des proches, cinq au plus.
-- Un rôle ne change pas : un proche ne devient pas propriétaire.
CREATE FUNCTION user_role_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    -- Deux inscriptions simultanées ne doivent pas dépasser la limite.
    PERFORM pg_advisory_xact_lock(5141700046);
    IF NOT EXISTS (SELECT 1 FROM "user") THEN
      NEW.role := 'owner';
    ELSE
      NEW.role := 'member';
      IF (SELECT count(*) FROM "user" WHERE role = 'member') >= 5 THEN
        RAISE EXCEPTION 'cinq proches au plus' USING ERRCODE = 'check_violation';
      END IF;
    END IF;
  ELSIF NEW.role IS DISTINCT FROM OLD.role THEN
    RAISE EXCEPTION 'le rôle d''un compte ne change pas' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER user_role_guard BEFORE INSERT OR UPDATE OF role ON "user"
  FOR EACH ROW EXECUTE FUNCTION user_role_guard();

-- Les espaces partageables (ADR 0046). Le reste — finances, mails, journal,
-- santé, documents, mémoire — n'entre jamais dans un espace partagé.
CREATE TABLE member_spaces (
  user_id text NOT NULL REFERENCES "user" (id) ON DELETE CASCADE,
  space text NOT NULL CHECK (space IN ('maison', 'streameo', 'calendrier', 'vacances', 'livres')),
  -- Le calendrier commun se consulte seulement (choix d'Alex du 15/12/2026).
  level text NOT NULL CHECK (level IN ('read', 'write')),
  granted_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, space),
  CHECK (space <> 'calendrier' OR level = 'read')
);

-- Invitations : un lien à usage unique, valable sept jours. Seule l'empreinte
-- SHA-256 du jeton est gardée : la base ne permet pas de le reconstituer.
CREATE TABLE member_invitations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  token_hash text NOT NULL UNIQUE CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  -- Le prénom affiché sur la page d'invitation (« Bienvenue, … »).
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 80),
  -- Les espaces ouverts à l'acceptation : [{ "space": "maison", "level": "write" }, …].
  spaces jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(spaces) = 'array'),
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  used_by text REFERENCES "user" (id) ON DELETE SET NULL,
  revoked_at timestamptz,
  CHECK (expires_at > created_at)
);

-- Ce que fait un proche s'inscrit à son nom dans le journal et l'audit :
-- « member:<identifiant du compte> » (les identifiants de Better Auth mêlent
-- majuscules et minuscules).
ALTER TABLE events DROP CONSTRAINT events_actor_check;
ALTER TABLE events ADD CONSTRAINT events_actor_check
  CHECK (actor ~ '^(owner|system|worker|ai|(connector|automation):[a-z0-9_-]+|member:[A-Za-z0-9_-]+)$');
ALTER TABLE audit_log DROP CONSTRAINT audit_log_actor_check;
ALTER TABLE audit_log ADD CONSTRAINT audit_log_actor_check
  CHECK (actor ~ '^(owner|system|worker|ai|(connector|automation):[a-z0-9_-]+|member:[A-Za-z0-9_-]+)$');
