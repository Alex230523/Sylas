-- Style Givre (ADR 0057) : les cartes sont en verre, plus transparentes qu'à l'étape 03 de la V7.
--
-- La transparence va maintenant de 0 à 60 % (36 % au départ : c'est le verre de la maquette validée par Alex),
-- et le menu est déplié au départ. Une ligne restée à l'ancienne transparence de départ (14 %) passe à la
-- nouvelle : sans cela, SYLAS garderait des cartes presque opaques chez celui qui n'a rien réglé. Tout autre
-- choix est gardé tel quel, et le menu enregistré (compact ou déplié) n'est pas touché.
-- Retour en arrière : l'ancien code lit une transparence jusqu'à 60 et la borne lui-même à 40.
ALTER TABLE appearance_settings DROP CONSTRAINT appearance_settings_transparency_check;
ALTER TABLE appearance_settings ADD CONSTRAINT appearance_settings_transparency_check CHECK (transparency BETWEEN 0 AND 60);
ALTER TABLE appearance_settings ALTER COLUMN transparency SET DEFAULT 36;
ALTER TABLE appearance_settings ALTER COLUMN rail SET DEFAULT 'expanded';
UPDATE appearance_settings SET transparency = 36 WHERE transparency = 14;
