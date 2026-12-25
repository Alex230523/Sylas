# 0062 — Santé : la fréquence cardiaque gardée comme une mesure du jour

- **Date** : 2026-12-25
- **Statut** : Acceptée (décision d'Alex du 25 décembre 2026)
- **Lot** : hors lot

## Contexte

SYLAS garde le pouls au repos, pas la fréquence cardiaque au fil de la journée. Le cahier des charges « Santé, Sport et objets connectés » la demande. Une montre en produit des centaines d'échantillons par jour : les garder un par un comme des observations ([ADR 0058](0058-observations-de-sante.md)) ferait des dizaines de milliers de lignes chiffrées par mois pour une courbe qu'Alex ne lit pas à la minute.

## Décision

- **Une valeur par jour**, dans `health_metrics`, sorte `heart_rate` : le plus bas, la moyenne et le plus haut reçus, et le nombre de points dont ils sont tirés. Chiffrée comme les autres mesures du jour ([ADR 0024](0024-sante-chiffree.md)) ; seuls la sorte et le jour sont en clair.
- **Réception** : la mesure `heart_rate` de Health Auto Export, agrégée (`Min`, `Avg`, `Max`) ou par échantillons (`qty`). Plusieurs points d'un même jour : le plus bas des plus bas, le plus haut des plus hauts, la moyenne des moyennes. Battements par minute seulement ; hors de 20 à 250, dans le désordre ou dans une autre unité, le point est écarté et compté.
- **Comme les autres mesures du jour** : un envoi remplace la valeur du jour, il doit donc contenir la journée entière.
- **Affichage** : Santé › Mesures seulement (connexion récente, [ADR 0053](0053-connexion-recente-30-minutes.md)) : courbe de la moyenne du jour, comparaison à la période d'avant, plus bas et plus haut dans le tableau des 30 derniers jours.
- **Aucune interprétation** : pas de zone, pas de seuil, pas d'alerte, pas de diagnostic. Elle n'entre **pas** dans la forme du jour, qui reste sur la nuit, la VFC et le pouls au repos.
- **Jamais hors de la zone santé** : ni briefing, ni notification, ni outil d'agent, ni IA, ni espace des proches.

## Conséquences

- La moyenne de plusieurs points est une moyenne de moyennes : exacte quand les points couvrent des durées égales (par heure, par jour), approchée sinon.
- Pas de courbe à l'intérieur d'une journée. Si elle devient utile, ce sera une autre décision (volume, durée de garde).
- La fréquence cardiaque d'une séance reste sur la séance (`workouts.avg_hr`, `max_hr`).
- Le rapport de suivi ([ADR 0061](0061-rapport-de-suivi.md)) ne la reprend pas encore.

## Alternatives écartées

- **Chaque échantillon en observation horodatée** : volume sans usage, et une table chiffrée à déchiffrer ligne par ligne pour tracer une journée.
- **Trois sortes séparées (plus bas, moyenne, plus haut)** : trois lignes par jour qui n'ont de sens qu'ensemble.
