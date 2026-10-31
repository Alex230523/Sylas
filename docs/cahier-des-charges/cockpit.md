# Cockpit

| Lot                | Difficulté | Urgence | État                         | Identifiant |
| ------------------ | ---------- | ------- | ---------------------------- | ----------- |
| 1, puis chaque lot | 2/5        | 5/5     | À venir (v0 du socle livrée) | `cockpit`   |

L'écran d'accueil façon salle de contrôle : 12 à 16 widgets visibles d'un coup sur grand écran, en colonne sur iPhone (les plus urgents en haut).

## Fonctionnalités

- Agenda du jour et de la semaine.
- Trois priorités du jour.
- Mails à traiter.
- Prises du jour (santé).
- Séance prévue (sport).
- Météo.
- Objectifs.
- Citation du jour.
- Hall of Fame tout en bas.
- Orbe SYLAS (état de l'assistant).

## Données et connecteurs

Tous les modules.

## Automatisations

| Automatisation    | Déclencheur → résultat                                                                                      | Lot |
| ----------------- | ----------------------------------------------------------------------------------------------------------- | --- |
| Briefing du matin | 6 h 30 → notification et cockpit : agenda, 3 priorités, mails urgents, prises du jour, séance prévue, météo | 2   |

## Liens avec les autres modules

Lit tous les modules ; ne stocke rien en propre (sauf la mise en page des widgets).

## Notes

La version 0 livrée au lot 00 n'affiche que des données réelles du socle : santé du système, notifications, journal, contextes, sécurité, feuille de route, connecteurs.

## Points ouverts

- Retours d'Alex sur la maquette grand écran avant la version iPhone.

## Contrat du module (à compléter au début de son lot)

Tables, événements émis et écoutés, écrans, connecteurs, tests et critères de recette — voir [src/domains/README.md](../../src/domains/README.md).
