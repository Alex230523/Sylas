-- « Demander un rattrapage » (31/12/2026) : Alex voit un trou dans ses messages et demande à la relève du Mac
-- de relire les dernières heures. Une seule demande à la fois ; la relève la reçoit à son passage suivant
-- (toutes les deux minutes) et recule son curseur. Rien n'est doublé : un message déjà reçu est reconnu.
CREATE TABLE message_relay_catchup (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  requested_at timestamptz NOT NULL DEFAULT now(),
  hours integer NOT NULL CHECK (hours BETWEEN 1 AND 72),
  -- Posé quand la relève a reçu la demande.
  delivered_at timestamptz
);
