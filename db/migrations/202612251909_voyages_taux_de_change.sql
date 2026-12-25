-- Voyages : le taux de change du budget d'un voyage.
--
-- Les dépenses reliées à un voyage viennent du compte en banque : elles sont en euros. Le budget, lui, peut être
-- prévu dans une autre monnaie (`trips.currency`). Pour les comparer, Alex note un taux : combien d'euros vaut
-- une unité de la monnaie du budget, et le jour de ce taux. SYLAS ne va chercher aucun taux ailleurs.
-- Un budget en euros n'a pas de taux. Taux et jour vont ensemble.
-- Les proches ne lisent pas ces colonnes : rien n'est accordé au rôle `sylas_member`.
-- Migration additive ; retour en arrière : ALTER TABLE trips DROP COLUMN fx_rate, DROP COLUMN fx_on.
ALTER TABLE trips
  ADD COLUMN fx_rate numeric(18, 8) CHECK (fx_rate > 0 AND fx_rate <= 1000000),
  ADD COLUMN fx_on date,
  ADD CONSTRAINT trips_fx_together CHECK ((fx_rate IS NULL) = (fx_on IS NULL)),
  ADD CONSTRAINT trips_fx_not_euro CHECK (fx_rate IS NULL OR currency <> 'EUR');
