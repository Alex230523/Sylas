-- 202612211950_messages_resume.sql
-- Pourquoi cette migration : Communication V7, étape 05D (MSG6). Le résumé « Derniers messages reçus » part de la
-- dernière consultation effective du résumé — pas du statut lu des conversations ni du curseur de la relève. Un
-- seul repère pour SYLAS (Mac et iPhone partagent le même), avancé seulement après un affichage réussi et visible ;
-- le repère d'avant sert à « Revoir le résumé précédent ».
-- Rappel : ne plus jamais modifier ce fichier une fois appliqué (ni le renommer une fois sur main).

CREATE TABLE message_recap_views (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  -- Fin du dernier lot affiché (heure d'arrivée dans SYLAS du message le plus récent du lot, ou de l'affichage).
  seen_until timestamptz NOT NULL,
  -- Le repère d'avant : le lot précédent va de là à `seen_until`.
  previous_until timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);
