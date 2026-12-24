# 0061 — Santé : un rapport de suivi calculé sur place, que seul Alex emporte

- **Date** : 2026-12-24
- **Statut** : Acceptée (demande d'Alex : cahier des charges « Santé, Sport et objets connectés » du 23 décembre 2026, section 7)
- **Lot** : hors lot

## Contexte

Santé › Mesures montre des courbes. Alex veut aussi une synthèse d'une semaine ou d'un mois : ce qui a été mesuré, combien de jours, l'écart avec la période d'avant, d'où viennent les valeurs, ce qui mérite d'être vérifié. Et pouvoir l'emporter (CSV, JSON), sans qu'une donnée de santé sorte de la zone protégée par un autre chemin.

## Décision

- **Calcul local et déterministe** (`src/domains/health/report.ts`) : aucune IA, aucun appel extérieur, aucun outil d'agent. Rien n'est stocké : le rapport est recalculé à chaque ouverture.
- **Zone santé** : la page `/sante/mesures/rapport` et le fichier (`GET /api/medical/report`) demandent une connexion de moins de 30 minutes ([ADR 0053](0053-connexion-recente-30-minutes.md)). L'ouverture et la sortie d'un fichier sont notées à l'audit (période et format, jamais une valeur).
- **Ce que dit une ligne** : la valeur de la période (moyenne des jours **mesurés**, ou dernière valeur pour le poids, la VO2 max et la composition), le nombre de jours mesurés sur le nombre de jours de la période, l'étendue, la période d'avant, l'écart, la provenance. Un jour sans mesure ne compte pas : jamais de zéro.
- **Un écart ne se donne qu'avec assez de jours** : au moins 3 jours mesurés de chaque côté pour une moyenne ; une valeur de chaque côté pour une « dernière valeur ». Un écart de pourcentage se dit en points.
- **« À vérifier » = constats techniques** : plusieurs provenances pour une même mesure sur la période (deux appareils ne mesurent pas pareil), masse maigre égale ou supérieure au poids dans une même pesée. Rien n'est corrigé ni interprété.
- **Une tension ne se moyenne pas** : chaque prise, ses deux chiffres.
- **Le fichier** est rendu au navigateur d'Alex (`Cache-Control: no-store`), n'est rangé ni dans Documents ni dans la recherche, et n'est jamais envoyé par mail. Le CSV neutralise toute cellule qui commencerait par un signe de formule.
- **Strava** : le rapport ne lit que `health_metrics` et `health_observations` ; il ne touche ni les séances ni le cache Strava ([ADR 0028](0028-sport-apple-sante-et-strava.md)).

## Conséquences

- Pas de rapport automatique ni de rappel : Alex l'ouvre quand il veut.
- Un PDF n'est pas produit : le navigateur imprime la page si besoin.
- Les rapprochements (entraînements et sommeil, charge et récupération) ne sont pas dans ce rapport : ils demandent de lire les séances, donc une décision sur ce qui est permis par source.

## Alternatives écartées

- **Faire rédiger la synthèse par une IA** : des mesures de santé chez un fournisseur, interdit par l'[ADR 0024](0024-sante-chiffree.md).
- **Ranger le fichier dans Documents** : une copie en clair hors de la zone santé, indexée par la recherche.
- **Envoyer le rapport par mail chaque semaine** : une donnée de santé dans une boîte mail.
- **Un score global de la période** : il classerait le corps au lieu de décrire des mesures.
