-- 202701020048_contacts_lien_sans_precision.sql
-- Pourquoi cette migration : Alex veut relier une personne à un projet sans devoir préciser son rôle (2 janvier 2027).
-- Un rôle porte toujours un type : « Contact » est le type sans précision, choisi d'office. Retour en arrière :
-- l'ancien code lit ce type comme n'importe quel autre.
INSERT INTO crm_relation_types (id, family, label, reverse_id, is_symmetric, builtin, position) VALUES
  ('contact', 'reseau', 'Contact', NULL, true, true, 79)
ON CONFLICT (id) DO NOTHING;
