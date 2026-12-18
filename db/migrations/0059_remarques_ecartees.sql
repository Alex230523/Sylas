-- Pourquoi cette migration : plan unique du 18/12/2026, étape 11. Sur
-- Aujourd'hui, « SYLAS a remarqué » doit pouvoir être accepté OU écarté. Une
-- remarque écartée ne revient pas de la journée, sur le Mac comme sur
-- l'iPhone : la décision vit donc en base, pas dans un cookie.
--
-- Une ligne = une remarque (son code, jamais son texte) écartée pour un jour.
-- Le lendemain, la remarque peut revenir si la situation dure.
-- Rappel : ne plus jamais modifier ce fichier une fois appliqué.

CREATE TABLE remark_dismissals (
  remark text NOT NULL CONSTRAINT remark_dismissals_code CHECK (remark ~ '^[a-z0-9-]{1,40}$'),
  day date NOT NULL,
  dismissed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (remark, day)
);
