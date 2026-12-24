-- Courses : rayon choisi à la main, et mémoire de ce qui est acheté souvent.

-- Rayon choisi par Alex pour un article. NULL : SYLAS le devine d'après le nom
-- (src/domains/health/shopping-aisles.ts), sans rien écrire.
ALTER TABLE shopping_list_items
  ADD COLUMN aisle text CHECK (
    aisle IS NULL OR aisle IN (
      'fruits-legumes', 'boulangerie', 'frais', 'viande-poisson', 'epicerie',
      'surgeles', 'boissons', 'hygiene', 'maison', 'autres'
    )
  );

-- « Souvent achetés » : une ligne par article, comptée à chaque fois qu'il est coché.
-- La liste elle-même se vide (« Vider ce qui est coché ») : sans cette table, rien ne dirait
-- ce qui revient. Les rachats posés par la règle de stock (compléments) n'y entrent pas.
CREATE TABLE shopping_history (
  -- Nom ramené en minuscules, sans accents ni espaces en trop : « Œufs » et « oeufs » comptent ensemble.
  label_key text PRIMARY KEY CHECK (length(label_key) BETWEEN 1 AND 200),
  -- Le nom tel qu'Alex l'a écrit la dernière fois.
  label text NOT NULL CHECK (length(trim(label)) BETWEEN 1 AND 200),
  aisle text,
  times integer NOT NULL DEFAULT 0 CHECK (times >= 0),
  last_bought_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX shopping_history_often ON shopping_history (times DESC, last_bought_at DESC);
