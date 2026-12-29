-- Objectif de course (29/12/2026, demande d'Alex) : un objectif se lit en allure par km ou en temps total, au choix,
-- et ce choix vaut partout dans Sport. L'allure par défaut : c'est ce qu'Alex a demandé.
ALTER TABLE sport_settings ADD COLUMN time_display text NOT NULL DEFAULT 'pace' CHECK (time_display IN ('pace', 'total'));
