-- 202612301326_wishlist_priorites_categories.sql
-- Pourquoi cette migration : la wishlist reprend le format de la page Notion d'Alex (30/12/2026). Ses cinq priorités
-- (« Alex très heureux », « Alex heureux », « Nécessité pour le travail », « Utile pour objectif perso », « Quand je
-- serai riche ») étaient ramenées à trois à l'import ; et une envie peut avoir plusieurs catégories (sport ET tech).
-- Rappel : ne plus jamais modifier ce fichier une fois appliqué (ni le renommer une fois sur main).

-- Deux priorités de plus. Les envies existantes gardent la leur.
ALTER TABLE wishes DROP CONSTRAINT wishes_priority_check;
ALTER TABLE wishes
  ADD CONSTRAINT wishes_priority_check CHECK (priority IN ('high', 'medium', 'work', 'goal', 'low', 'someday'));

-- Plusieurs catégories. `category` reste : c'est la première, lue par la wishlist des proches (sylas_shared_wishlist).
ALTER TABLE wishes
  ADD COLUMN categories text[] NOT NULL DEFAULT '{}'
    CHECK (cardinality(categories) <= 8 AND array_position(categories, NULL) IS NULL);
UPDATE wishes SET categories = ARRAY[category] WHERE category IS NOT NULL;
