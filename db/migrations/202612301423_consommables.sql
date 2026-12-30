-- 202612301423_consommables.sql
-- Pourquoi cette migration : l'onglet « Consommables » d'Inventaire (30/12/2026, demande d'Alex). Pas le stock du
-- frigo : ce qu'on rachète quand il n'en reste presque plus (brosses à dents, flacons, piles). Un bouton retire 1 ;
-- sous un seuil réglable par article, SYLAS prévient une fois. Les médicaments suivis dans Santé gardent leur stock
-- là-bas : rien n'est copié ici.
-- Rappel : ne plus jamais modifier ce fichier une fois appliqué (ni le renommer une fois sur main).

CREATE TABLE consumables (
  item_id uuid PRIMARY KEY REFERENCES items (id) ON DELETE CASCADE,
  -- Combien il en reste, en unités entières (flacons, boîtes, pièces).
  quantity integer NOT NULL DEFAULT 0 CHECK (quantity BETWEEN 0 AND 100000),
  -- Prévenir quand il en reste ce nombre ou moins. Vide : jamais.
  alert_at integer CHECK (alert_at IS NULL OR alert_at BETWEEN 0 AND 1000),
  -- Le mot qui compte l'article (« flacon », « boîte »). Vide : « unité ».
  unit text CHECK (unit IS NULL OR length(unit) <= 40),
  -- Où c'est rangé (« Salle de bain »).
  place text CHECK (place IS NULL OR length(place) <= 100),
  -- L'alerte de l'épisode en cours : posée quand le stock passe sous le seuil, vidée quand il remonte.
  low_notified_at timestamptz
);
