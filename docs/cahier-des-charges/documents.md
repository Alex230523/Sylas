# Documents et admin

| Lot | Difficulté | Urgence | État    | Identifiant |
| --- | ---------- | ------- | ------- | ----------- |
| 3   | 2/5        | 3/5     | À venir | `documents` |

Factures, contrats, garanties, attestations et scans, rangés seuls par Paperless-ngx.

## Fonctionnalités

- OCR et classement automatique.
- Dates d'expiration (contrats, garanties, papiers).
- Pièces jointes des mails et scans iPhone.

## Données et connecteurs

Paperless-ngx (sur le NAS), pièces jointes, scans iPhone.

## Automatisations

| Automatisation          | Déclencheur → résultat                                                                                            | Lot |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------- | --- |
| Facture → rapprochement | Facture reçue → rangée dans Paperless, liée à sa transaction ; si c'est un objet, garantie ajoutée à l'inventaire | 4   |

## Éléments

Types inscrits dans la table `items` (catalogue `src/lib/items/kinds.ts`) : `document` (Document).

## Liens avec les autres modules

Mails, Finances, Inventaire, Santé, Voyages.

## Contrat du module (à compléter au début de son lot)

Tables, événements émis et écoutés, écrans, connecteurs, tests et critères de recette — voir [src/domains/README.md](../../src/domains/README.md).
