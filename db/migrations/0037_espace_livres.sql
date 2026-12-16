-- 0037_espace_livres.sql
-- Pourquoi cette migration : l'espace « Livres » des proches (lot 16, partie 2).
-- Un proche parcourt la bibliothèque d'Alex et peut demander un livre ; la
-- demande devient une tâche pour Alex, qui prête (ou non) avec l'écran des prêts.
-- Rappel : ne plus jamais modifier ce fichier une fois appliqué.

CREATE TABLE member_book_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  -- Le proche qui demande ; retirer son accès efface ses demandes.
  user_id text NOT NULL REFERENCES "user" (id) ON DELETE CASCADE,
  book_item_id uuid NOT NULL REFERENCES items (id) ON DELETE CASCADE,
  -- La tâche d'Alex : la cocher ou l'annuler clôt la demande.
  task_item_id uuid REFERENCES items (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  cancelled_at timestamptz
);
CREATE INDEX member_book_requests_user_idx ON member_book_requests (user_id, book_item_id);
