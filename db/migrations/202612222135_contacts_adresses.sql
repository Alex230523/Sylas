-- 202612222135_contacts_adresses.sql
-- Pourquoi cette migration : Communication V7, étape 09A (C9). Les adresses postales actuelles d'une personne
-- (ADR de la vCard : domicile, travail, autre) entrent dans la fiche. Pas de coordonnées ni d'historique des
-- domiciles : SYLAS ne géocode pas le carnet. Les fiches iCloud déjà relevées reçoivent leurs adresses depuis la
-- vCard gardée, au prochain relevé des contacts (rien n'est envoyé à iCloud pour cela).
-- Rappel : ne plus jamais modifier ce fichier une fois appliqué (ni le renommer une fois sur main).

ALTER TABLE crm_people ADD COLUMN addresses jsonb NOT NULL DEFAULT '[]'
  CHECK (jsonb_typeof(addresses) = 'array' AND jsonb_array_length(addresses) <= 20);

-- Fiches dont la vCard gardée n'a pas encore été relue pour ses adresses (rattrapage au relevé suivant).
ALTER TABLE crm_people ADD COLUMN addresses_read boolean NOT NULL DEFAULT false;
UPDATE crm_people SET addresses_read = true WHERE vcard IS NULL;
