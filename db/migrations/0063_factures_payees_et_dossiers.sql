-- Pourquoi cette migration : plan unique du 18/12/2026, étape 21. Deux
-- fenêtres d'Aujourd'hui demandent ce que SYLAS ne gardait pas.
--
-- 1. « Marquer payée » sur une facture reçue par mail : un statut LOCAL. Rien
--    n'est viré, aucune transaction n'est créée ni modifiée (les dépenses
--    arrivent par la banque, dans Actual Budget). Une ligne par mail : marquer
--    deux fois ne change rien.
--
-- 2. Le dossier d'un projet (« Subside 2027 ») : sa date de dépôt et le montant
--    demandé, saisis par Alex sur la page du projet. Facultatifs : un projet
--    qui n'est pas un dossier les laisse vides.
--
-- Rappel : ne plus jamais modifier ce fichier une fois appliqué.

CREATE TABLE mail_bill_payments (
  mail_item_id uuid PRIMARY KEY REFERENCES mail_messages (item_id) ON DELETE CASCADE,
  paid_on date NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE projects
  ADD COLUMN filing_on date,
  ADD COLUMN requested_eur numeric(12, 2) CHECK (requested_eur IS NULL OR (requested_eur >= 0 AND requested_eur <= 100000000));
