# 2027-01-01 — A — L'onglet « Objets » s'appelle « Inventaire »

Demande d'Alex (30/12/2026, confirmée le 01/01/2027) : dans le module Inventaire, l'onglet « Objets » devient « Inventaire ».

- L'onglet et le titre de la page changent ; l'adresse reste `/inventaire/objets` (liens et notifications inchangés).
- Ses sous-onglets gardent leurs noms : Objets, Prêts, Pour l'assurance.
- Aucune donnée touchée, aucune migration.

## Import Notion : pas de doublon avec une envie déjà là

Les 35 envies de la wishlist Notion d'Alex ont été ajoutées le 01/01/2027 par l'action `inventory.wish.create` (agent connecté), donc sans identifiant Notion. L'import (`npm run import:notion -- --wishlist …`) reconnaît maintenant une envie ouverte sans identifiant Notion qui porte le même nom (majuscules et espaces ignorés) : il la compte comme déjà là et ne la recrée pas.
