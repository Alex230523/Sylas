# Santé

| Lot | Difficulté | Urgence | État    | Identifiant |
| --- | ---------- | ------- | ------- | ----------- |
| 3   | 2/5        | 3/5     | À venir | `sante`     |

Compléments, médicaments, rendez-vous et dossier de santé, chiffrés dans la base.

## Fonctionnalités

- Compléments et médicaments : posologie, rappels, bouton « pris », stock.
- Problèmes de santé et historique.
- Médecins et rendez-vous.
- Vaccins.
- Documents médicaux.

## Données et connecteurs

Saisie, Apple Santé, Paperless.

## Automatisations

| Automatisation            | Déclencheur → résultat                                                                           | Lot |
| ------------------------- | ------------------------------------------------------------------------------------------------ | --- |
| Rappels de prise et stock | Heure de prise → notification avec bouton « pris » ; stock bas → tâche « racheter »              | 3   |
| Courses partagées         | Liste de courses commune avec la famille ; compléments et médicaments en stock bas ajoutés seuls | 3   |

## Éléments

Types inscrits dans la table `items` (catalogue `src/lib/items/kinds.ts`) : `health_record` (Santé).

## Liens avec les autres modules

Agenda (rendez-vous), Documents, Tâches, Sport.

## Notes

Zone sensible : connexion récente exigée ; contenu chiffré par l'application (ADR 0007) ; jamais envoyé à Claude sans nécessité.

## Contrat du module (à compléter au début de son lot)

Tables, événements émis et écoutés, écrans, connecteurs, tests et critères de recette — voir [src/domains/README.md](../../src/domains/README.md).
