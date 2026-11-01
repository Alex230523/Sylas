# Maison connectée et Streameo

| Lot | Difficulté | Urgence | État    | Identifiant       |
| --- | ---------- | ------- | ------- | ----------------- |
| 9   | 3/5        | 1/5     | À venir | `maison-streameo` |

Home Assistant pour la maison, et Streameo, la plateforme vidéo d'Alex.

## Fonctionnalités

- Appareils, scènes et automatisations Home Assistant.
- Mode absence pendant un voyage.
- Streameo : profils, reprise de lecture, historique.

## Données et connecteurs

Home Assistant, Streameo.

## Automatisations

| Automatisation  | Déclencheur → résultat                                                                                                | Lot |
| --------------- | --------------------------------------------------------------------------------------------------------------------- | --- |
| Soirée Streameo | Film lancé sur Streameo → lumières tamisées par Home Assistant ; film terminé → ajouté à l'historique et aux trophées | 9   |
| Mode absence    | Voyage en cours → maison en mode absence, réponse automatique de mail proposée                                        | 9   |

## Liens avec les autres modules

Voyages, Hall of Fame.

## Points ouverts

- Garder deux baies du NAS libres pour les vidéos de Streameo.

## Contrat du module (à compléter au début de son lot)

Tables, événements émis et écoutés, écrans, connecteurs, tests et critères de recette — voir [src/domains/README.md](../../src/domains/README.md).
