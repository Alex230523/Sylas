-- 202612241712_sante_appareils.sql
-- Pourquoi cette migration : centre des appareils de santé (cahier des charges
-- « Santé, Sport et objets connectés », lot B). Alex note les appareils qu'il
-- utilise (balance, montre, tensiomètre…) et par quel chemin leurs mesures
-- arrivent ; SYLAS montre, par appareil, ce qui est réellement reçu.
--
-- Une fiche dit quel appareil de santé Alex possède : tout son contenu est
-- CHIFFRÉ (contexte « health:device:<id>:data ») et ne se lit que dans la zone
-- santé. Aucun accord au rôle des proches.
-- Rappel : ne plus jamais modifier ce fichier une fois appliqué (ni le renommer une fois sur main).

CREATE TABLE health_devices (
  id uuid PRIMARY KEY,
  data_encrypted text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
