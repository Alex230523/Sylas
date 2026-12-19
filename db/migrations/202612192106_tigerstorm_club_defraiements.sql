-- Plan unique 31 : Tigerstorm, club et défraiements.

-- La description d'un projet, écrite par Alex (« ASBL · foot en fauteuil électrique · Bruxelles ») :
-- SYLAS ne l'invente pas, la fenêtre propose de l'écrire. Pas d'accès pour le rôle des proches.
ALTER TABLE project_settings
  ADD COLUMN description text CHECK (description IS NULL OR length(trim(description)) BETWEEN 1 AND 160);

-- Les seuils d'alerte d'un plafond de défraiement, réglables : 80 % et 95 % par défaut, comme avant.
-- Un plafond existant garde ces valeurs ; Alex les corrige avec le plafond.
ALTER TABLE allowance_caps
  ADD COLUMN warn_ratio numeric(4, 3) NOT NULL DEFAULT 0.8 CHECK (warn_ratio > 0 AND warn_ratio < 1),
  ADD COLUMN critical_ratio numeric(4, 3) NOT NULL DEFAULT 0.95 CHECK (critical_ratio > 0 AND critical_ratio <= 1),
  ADD CONSTRAINT allowance_caps_thresholds_order CHECK (warn_ratio < critical_ratio);
