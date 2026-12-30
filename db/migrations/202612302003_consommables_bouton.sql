-- Bouton physique des consommables (30/12/2026) : une portée de jeton de plus, « consommables ».
-- Elle ne permet que d'entamer une unité d'un consommable (POST /api/capture/consommable).
ALTER TABLE capture_tokens DROP CONSTRAINT capture_tokens_scope_check;
ALTER TABLE capture_tokens ADD CONSTRAINT capture_tokens_scope_check
  CHECK (scope IN ('capture','assistant','documents','sante','sport','notes','streameo','homestead','messages','voyages','consommables'));
