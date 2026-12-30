-- 202612292113_contacts_proposes.sql
-- Pourquoi cette migration : demande d'Alex du 29/12/2026 : SYLAS propose de
-- créer les fiches des personnes avec qui il échange vraiment (mails dans les
-- deux sens, conversations directes sans fiche). Une proposition écartée ne
-- doit plus revenir : on garde ici ce qu'Alex a écarté, rien d'autre.
-- Les propositions elles-mêmes ne sont pas stockées : elles se recalculent.
-- Aucun accord au rôle des proches : cette table reste à Alex.
-- Rappel : ne plus jamais modifier ce fichier une fois appliqué (ni le renommer une fois sur main).

CREATE TABLE crm_proposal_dismissals (
  -- 'mail' : une adresse en minuscules ; 'thread' : l'identifiant d'une conversation.
  kind text NOT NULL CHECK (kind IN ('mail', 'thread')),
  ref text NOT NULL CHECK (length(ref) BETWEEN 3 AND 320 AND ref = lower(ref)),
  dismissed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (kind, ref)
);
