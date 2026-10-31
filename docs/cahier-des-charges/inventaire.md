# Inventaire digital

| Lot | Difficulté | Urgence | État    | Identifiant  |
| --- | ---------- | ------- | ------- | ------------ |
| 8   | 2/5        | 2/5     | À venir | `inventaire` |

Bibliothèque, objets, collections, wishlist, prêts et papiers d'identité.

## Fonctionnalités

- Bibliothèque (scan ISBN).
- Objets et outils avec garantie et valeur pour l'assurance.
- Collections, wishlist.
- Prêts d'objets.
- Papiers d'identité et leurs échéances.

## Données et connecteurs

Open Library, Paperless, import Notion (Library, Wishlist).

## Éléments

Types inscrits dans la table `items` (catalogue `src/lib/items/kinds.ts`) : `object` (Objet), `book` (Livre).

## Liens avec les autres modules

Documents (garanties), Finances, CRM (prêts, wishlist), Hall of Fame (livres).

## Notes

Papiers d'identité : champs chiffrés, jamais envoyés à Claude.

## Contrat du module (à compléter au début de son lot)

Tables, événements émis et écoutés, écrans, connecteurs, tests et critères de recette — voir [src/domains/README.md](../../src/domains/README.md).
