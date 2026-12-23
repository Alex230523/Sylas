-- 202612222259_reseau_proximite.sql
-- Pourquoi cette migration : Communication V7, étape 09B (C10). « Mon réseau » place chaque personne sur une des
-- cinq couronnes de proximité. La suggestion se calcule à partir des faits ; seul le choix d'Alex est gardé (une
-- couronne fixée à la main l'emporte toujours), avec la dernière suggestion, qui sert de zone de stabilité pour
-- éviter qu'une personne oscille entre deux couronnes. L'importance d'un groupe pour Alex se règle par dimension
-- (personnelle, professionnelle, vie actuelle), indépendamment du volume d'échanges.
-- Rien de cela ne modifie un lien, une étiquette de relation ou une autorisation.
-- Rappel : ne plus jamais modifier ce fichier une fois appliqué (ni le renommer une fois sur main).

CREATE TABLE crm_network_people (
  person_id uuid PRIMARY KEY REFERENCES crm_people (item_id) ON DELETE CASCADE,
  -- Couronne choisie par Alex (1 = cercle intime … 5 = relation éloignée) ; NULL : la suggestion s'applique.
  manual_level smallint CHECK (manual_level BETWEEN 1 AND 5),
  manual_at timestamptz,
  -- Dernière suggestion retenue (zone de stabilité) et son score.
  suggested_level smallint CHECK (suggested_level BETWEEN 1 AND 5),
  suggested_score real,
  suggested_at timestamptz
);

CREATE TABLE crm_network_groups (
  group_key text NOT NULL CHECK (group_key ~ '^[a-z0-9:-]{2,80}$'),
  dimension text NOT NULL CHECK (dimension IN ('personnelle', 'professionnelle', 'actuelle')),
  importance text NOT NULL CHECK (importance IN ('majeur', 'habituel', 'peripherique')),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (group_key, dimension)
);
