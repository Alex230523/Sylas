-- Mails : les vieux mails ne font plus de bruit (demande d'Alex du 27/12/2026).
--
-- 1. Une limite d'âge, en jours, réglable (250 par défaut) : au-delà, un mail de la boîte de réception n'entre plus
--    dans « À traiter » d'Aujourd'hui ni dans la préparation d'un rendez-vous, et n'est plus trié par l'IA.
--    Une seule ligne ; sans ligne, la valeur par défaut du code vaut.
-- 2. Le « ménage » : marquer traités d'un coup les mails plus vieux que la limite. Pour pouvoir l'annuler, on garde
--    l'instant exact écrit dans `mail_messages.handled_at` : annuler remet à traiter les mails qui portent cet
--    instant-là, et eux seuls. Rien n'est gardé des mails eux-mêmes.
-- Migration additive ; retour en arrière : DROP TABLE mail_old_cleanups, mail_age_settings.
CREATE TABLE mail_age_settings (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  max_age_days integer NOT NULL CHECK (max_age_days BETWEEN 30 AND 3650),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER mail_age_settings_updated_at BEFORE UPDATE ON mail_age_settings FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE mail_old_cleanups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  handled_at timestamptz NOT NULL UNIQUE,
  max_age_days integer NOT NULL CHECK (max_age_days BETWEEN 30 AND 3650),
  mails integer NOT NULL CHECK (mails > 0),
  undone_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
