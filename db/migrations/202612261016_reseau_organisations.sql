-- 202612261016_reseau_organisations.sql
-- Pourquoi cette migration : Communication V7, étape 16F (C10). Alex choisit les organisations montrées comme un groupe
-- dans « Mon réseau ». Leurs membres viennent des fiches (affiliations en cours) : rien n'est ressaisi ni recopié.
-- Non montrée par défaut : un carnet compte bien plus d'organisations que la carte ne peut en porter.
-- Seulement additive : l'ancien code ignore cette colonne.
-- Rappel : ne plus jamais modifier ce fichier une fois appliqué (ni le renommer une fois sur main).

ALTER TABLE crm_organizations ADD COLUMN on_network boolean NOT NULL DEFAULT false;
