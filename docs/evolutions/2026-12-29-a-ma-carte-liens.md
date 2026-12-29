# 2026-12-29 — A — « Ma carte », étape 1 : la vue Liens

Maquette validée par Alex le 29/12 (canevas « SYLAS — Carte des contacts »). Trois étapes : la vue Liens (ici), « Demander à la carte », puis la vue Lieux et « Voir leurs liens ».

## Ce qui change pour Alex

- Contacts › **Ma carte** remplace « Mon réseau » et « Carte » : un seul écran, deux onglets, **Liens** et **Lieux**.
- Les bulles sont pleines, avec les initiales. La couleur se choisit au-dessus de la carte : cercle, projet, relation ou **dernier échange** (moins d'un mois, un à six mois, plus de six mois, aucun connu).
- À droite, **À faire avec ton réseau** : qui recontacter, les anniversaires des quatorze prochains jours, la question du jour.
- Une personne dont le délai est dépassé porte une pastille sur la carte.
- Choisir une bulle pose sa fiche dans le volet. Le **rappel** s'y règle : durée courante ou « Autre durée », de 7 à 730 jours, pour cette personne seulement. « Autre durée » existe aussi dans la fiche et dans « Relations à entretenir ».

## Ce qui ne change pas

- L'alerte existait déjà : passé le délai, SYLAS prévient une fois, dans les notifications et sur le téléphone si elles y sont activées. Le volet la montre maintenant sur la carte.
- Proximité, « Pourquoi ici ? », Organiser, groupes, organisations, filtres, Évolution, Qui connaît qui : inchangés.
- Aucune donnée nouvelle, aucune migration, aucune double saisie : les rappels sont ceux de « Relations à entretenir ».

## Choix

- La fiche d'une bulle ne flotte plus sur la carte dans « Ma carte » : elle cachait les voisines. Dans la vue Relationnelle d'une fiche, elle reste ancrée.
- L'encre des initiales (blanche ou noire) est calculée sur le fond : 4,5 : 1 au moins sur chaque teinte.
- Une personne dont on attend déjà une réponse par mail n'est pas dans « À recontacter » : sa relance suffit, comme pour la notification.

## Limites

- Jamais vu avec le vrai carnet : taille des bulles et lisibilité à vérifier avec 150 personnes.
- La vue Lieux n'a que le nouvel en-tête ; « Demander à la carte » et « Voir leurs liens » restent à faire.
- Retirés de la maquette à la demande d'Alex : remonter le temps sur la carte, « Cette semaine », « Un pont possible », « Autour de moi », « Sur ta route ».

## Technique

- `map-tabs.tsx`, `map.module.css`, `network-today.tsx`, `network-reminder.tsx`, `CadenceField` (`touch-card.tsx`), `network-colors.ts`.
- `NetworkGraph` : `side`, `touches`, couleur « echange ».
