-- 202612241226_sante_observations.sql
-- Pourquoi cette migration : socle des mesures (ADR 0058). `health_metrics`
-- garde UNE valeur par sorte et par jour : assez pour les tuiles, pas pour deux
-- pesées le même jour, une prise de tension (deux chiffres pris ensemble) ou
-- une mesure par membre. Cette table garde chaque observation à son heure, avec
-- sa provenance. `health_metrics` n'est ni modifiée ni recopiée : elle reste la
-- valeur du jour des neuf mesures d'origine.
--
-- En clair : la sorte, l'heure, la source d'entrée, le membre. Chiffrés
-- (contexte « health:observation:<id>:data ») : la valeur, l'unité, la nature et
-- la provenance détaillée (application, appareil), qui dit quel appareil Alex
-- possède. Aucune empreinte de la valeur : un poids se retrouverait par essais.
-- Rappel : ne plus jamais modifier ce fichier une fois appliqué (ni le renommer une fois sur main).

CREATE TABLE health_observations (
  id uuid PRIMARY KEY,
  -- Sorte canonique du catalogue (src/domains/health/catalog.ts) : une nouvelle sorte ne demande pas de migration.
  kind text NOT NULL CHECK (kind ~ '^[a-z][a-z0-9_]{1,39}$'),
  measured_at timestamptz NOT NULL,
  -- Jour local (Europe/Brussels) de la mesure, calculé à la réception.
  day date NOT NULL,
  -- Décalage horaire lu dans la date reçue (minutes) ; NULL quand la source ne le dit pas.
  utc_offset_minutes smallint CHECK (utc_offset_minutes BETWEEN -840 AND 840),
  -- Par où l'observation est entrée dans SYLAS (pas la marque de l'appareil, qui est chiffrée).
  source text NOT NULL CHECK (source IN ('apple_health', 'garmin', 'file', 'manual')),
  segment text NOT NULL DEFAULT '' CHECK (segment IN ('', 'left_arm', 'right_arm', 'left_leg', 'right_leg', 'trunk')),
  -- Les valeurs d'une même prise (une pesée et sa composition) partagent ce numéro, quand la source le permet.
  session_id uuid,
  data_encrypted text NOT NULL,
  import_version smallint NOT NULL DEFAULT 1,
  received_at timestamptz NOT NULL DEFAULT now(),
  -- Retirée par Alex : la ligne reste (sans valeur lisible à l'écran) pour qu'un renvoi ne la fasse pas revenir.
  removed_at timestamptz,
  -- Le même échantillon renvoyé (même sorte, même instant, même source, même membre) n'est jamais doublé.
  UNIQUE (kind, measured_at, source, segment)
);
CREATE INDEX health_observations_recent ON health_observations (kind, day DESC) WHERE removed_at IS NULL;
