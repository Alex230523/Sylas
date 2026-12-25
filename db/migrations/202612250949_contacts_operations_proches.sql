-- 202612250949_contacts_operations_proches.sql
-- Pourquoi cette migration : Communication V7, étape 14C (C4). Un proche noté sur une fiche peut désigner sa propre fiche ;
-- une opération de Finances proposée pour une personne et écartée par Alex ne revient plus. Une opération reliée est un
-- lien ordinaire entre éléments (item_links, « Concerne ») : aucune copie, rien ne change dans Finances.
-- Rappel : ne plus jamais modifier ce fichier une fois appliqué (ni le renommer une fois sur main).

ALTER TABLE crm_person_facts ADD COLUMN linked_person_id uuid REFERENCES crm_people (item_id) ON DELETE SET NULL;
CREATE INDEX crm_person_facts_linked ON crm_person_facts (linked_person_id) WHERE linked_person_id IS NOT NULL;

CREATE TABLE crm_person_transaction_refusals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  person_item_id uuid NOT NULL REFERENCES crm_people (item_id) ON DELETE CASCADE,
  transaction_item_id uuid NOT NULL REFERENCES finance_transactions (item_id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (person_item_id, transaction_item_id)
);
