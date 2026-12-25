# 0063 — Santé : les nuits d'un capteur coupées en deux moitiés, sans seuil

- **Date** : 2026-12-25
- **Statut** : Acceptée (Alex, le 25 décembre 2026 : « le mieux selon toi »)
- **Lot** : hors lot

## Contexte

« Nuits et air de la chambre » ([ADR 0060](0060-nuits-et-air-de-la-chambre.md)) montre, nuit par nuit, ce que les capteurs de la chambre ont relevé. Le cahier des charges demande aussi de comparer des groupes de nuits. Comparer « moins de 19 °C » à « plus de 19 °C » obligerait SYLAS à choisir un seuil : ce serait une recommandation déguisée.

## Décision

- **Deux moitiés égales, par capteur** : les nuits rapprochées de la période sont triées d'après la moyenne du capteur cette nuit-là, puis coupées en deux. La coupure vient des nuits d'Alex, pas d'un chiffre choisi par SYLAS. Avec un nombre impair, la nuit du milieu est mise de côté.
- **Ce qui est dit** : pour chaque moitié, l'étendue du capteur, le nombre de nuits et la **durée de sommeil moyenne**. Rien d'autre : pas de phases, pas de VFC, pas d'écart en pourcentage, pas de coefficient.
- **Au moins 7 nuits par moitié**, sinon rien n'est affiché et la page dit pourquoi. Si les deux moitiés se touchent (même valeur de part et d'autre de la coupure), rien non plus : la coupure ne séparerait rien.
- **Aucune cause affirmée** : la page rappelle que la saison, le jour de la semaine ou une séance peuvent jouer autant que l'air de la chambre.
- **Mêmes règles que l'ADR 0060** : coupé par défaut, calculé à l'affichage (`nightHalves`, fonction pure), jamais stocké, zone santé seulement, jamais dans Maison, chez un proche, dans un outil d'agent ou une IA.

## Conséquences

- Sur 30 jours, il faut presque toutes les nuits relevées pour atteindre 14 : la coupure se lit surtout sur 90 jours et plus.
- Deux moitiés ne séparent pas les effets : c'est une description, pas une analyse.

## Alternatives écartées

- **Un seuil fixe** (19 °C, 1 000 ppm) : un avis de santé ou de confort que SYLAS ne donne pas.
- **Un seuil réglable par Alex** : plus souple, mais invite à chercher le seuil qui « montre » quelque chose.
- **Trois groupes ou plus** : trop peu de nuits par groupe avant plusieurs mois.
