-- Lot 15 : couleurs des casquettes choisies par Alex le 16/12/2026 (Tigerstorm
-- orange, Prêt vert foncé, perso rose, santé vert), et le nouveau nom de
-- Powerchair Manager. Seules les valeurs d'origine changent : une couleur ou un
-- nom déjà modifié dans Réglages › Contextes reste tel quel.
UPDATE contexts SET color = '#EA580C' WHERE id = 'tigerstorm' AND color = '#F59E0B';
UPDATE contexts SET color = '#166534' WHERE id = 'pret' AND color = '#34D399';
UPDATE contexts SET color = '#BE185D' WHERE id = 'perso' AND color = '#7DD3FC';
UPDATE contexts SET color = '#047857' WHERE id = 'sante' AND color = '#F472B6';
UPDATE contexts SET color = '#0369A1' WHERE id = 'powerchair-manager' AND color = '#FB923C';
UPDATE contexts SET label = 'Parasport Manager' WHERE id = 'powerchair-manager' AND label = 'Powerchair Manager';
