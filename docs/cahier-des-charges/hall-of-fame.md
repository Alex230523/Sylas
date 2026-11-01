# Hall of Fame et objectifs

| Lot | Difficulté | Urgence | État    | Identifiant    |
| --- | ---------- | ------- | ------- | -------------- |
| 6   | 3/5        | 2/5     | À venir | `hall-of-fame` |

La mémoire des réussites : trophées automatiques, billets, frise de vie, objectifs annuels.

## Fonctionnalités

- Trophées automatiques.
- Historique des billets (ciné, concerts, voyages, événements).
- Frise de vie.
- Objectifs annuels à progression automatique.
- Récap annuel.

## Données et connecteurs

Tous les modules, liste « Lore » (import Notion) — importée dès le lot 1 en objectifs (élément `goal`, `metadata.list = "lore"`), affichés par ce module au lot 6.

## Automatisations

| Automatisation              | Déclencheur → résultat                                                                                                    | Lot |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------- | --- |
| Réservation → tout se range | Billet ou réservation (ciné, concert, vol, hôtel) → événement dans l'agenda, souvenir, voyage créé, PDF dans Paperless    | 6   |
| Trophées automatiques       | Record battu, nouveau pays, 100e séance, skill débloqué, ligne de la bucket list cochée → trophée et notification         | 6   |
| Idée du mois                | 1er du mois → une ligne de la bucket list proposée selon la saison et l'agenda                                            | 6   |
| Récap annuel                | 31 décembre → l'année : pays, séances, concerts, livres, trophées ; texte prêt à graver sur le cadre hexagonal de l'année | 6   |

## Éléments

Types inscrits dans la table `items` (catalogue `src/lib/items/kinds.ts`) : `ticket` (Billet), `trophy` (Trophée), `goal` (Objectif).

## Liens avec les autres modules

Sport, Voyages, Inventaire (livres), Cockpit.

## Contrat du module (à compléter au début de son lot)

Tables, événements émis et écoutés, écrans, connecteurs, tests et critères de recette — voir [src/domains/README.md](../../src/domains/README.md).
