-- 202612271347_finances_biens_reperes.sql
-- Pourquoi cette migration : suite des biens immobiliers (ADR 0068), réponse
-- d'Alex du 27/12/2026 : fiscalité, certificats et indexation du loyer, pour
-- Bruxelles et la Wallonie (ADR 0072). La fiche garde le certificat PEB et le
-- revenu cadastral ; le bail garde sa date de signature (elle fixe le délai
-- d'enregistrement et l'indice de départ), le loyer de base du contrat, l'indice
-- de départ une fois relevé, et la date de la dernière indexation.
-- Rappel : ne plus jamais modifier ce fichier une fois appliqué (ni le renommer une fois sur main).

ALTER TABLE properties
  ADD COLUMN peb_class text CHECK (peb_class IS NULL OR peb_class IN ('A++', 'A+', 'A', 'B', 'C', 'D', 'E', 'F', 'G')),
  ADD COLUMN peb_valid_until date,
  -- Revenu cadastral non indexé, tel qu'il figure sur l'avertissement-extrait de rôle, en centimes.
  ADD COLUMN cadastral_income_cents bigint CHECK (cadastral_income_cents IS NULL OR cadastral_income_cents >= 0);

ALTER TABLE property_leases
  ADD COLUMN signed_on date,
  -- Loyer de base : celui du contrat, hors charges. Le loyer en cours (rent_cents) change à chaque indexation, pas lui.
  ADD COLUMN base_rent_cents bigint CHECK (base_rent_cents IS NULL OR base_rent_cents >= 0),
  -- Indice santé du mois qui précède la signature, relevé par Alex (Statbel).
  ADD COLUMN base_index numeric(8, 2) CHECK (base_index IS NULL OR base_index > 0),
  ADD COLUMN last_indexed_on date;
