# 0073 — Biens immobiliers : rappels sur la page Aujourd'hui

- **Date** : 2026-12-27
- **Statut** : Acceptée (réponses d'Alex du 27 décembre 2026 : rappels « fin de bail et préavis », « loyer non reçu », « indexation du loyer », « échéances du bien »)
- **Lot** : hors lot, suite des ADR [0068](0068-biens-immobiliers.md) à [0072](0072-reperes-par-region.md)

## Contexte

Les constats d'un bien (loyer qui ne se voit pas, bail à son terme, enregistrement, indexation, problèmes) n'apparaissaient que sur les écrans des biens. Alex ne les ouvre pas tous les jours.

## Décision

- **Les rappels vont dans « À savoir » de la page Aujourd'hui**, sous l'étiquette « Biens », avec le nom du bien et un lien vers la bonne partie de sa fiche.
- **Ce sont les mêmes constats que sur les écrans des biens**, calculés par les mêmes fonctions : loyer qui ne se voit pas (un seul par bien, le mois le plus ancien), logement vide, bail qui arrive à son terme ou terme dépassé, enregistrement à faire ou en retard, indexation possible, problèmes à régler, certificat PEB qui expire dans 90 jours ou déjà expiré.
- **Seuls les biens « en cours »** en font. Un projet ou un ancien bien ne rappelle rien.
- **Aucun montant** dans la ligne : la fiche les montre.
- **Six lignes au plus**, les plus pressantes d'abord (celles marquées « attention »).
- **Pas de notification, pas de tâche, pas de mail** : un rappel est une ligne qui disparaît quand sa cause disparaît. Un problème a déjà sa tâche ([ADR 0070](0070-problemes-et-travaux-d-un-bien.md)).
- **Coût pour la page Aujourd'hui** : une lecture tant qu'aucun bien n'est en cours ; cinq sinon, lancées avec un groupe de lectures existant. Rien si le module Finances est masqué.

## Conséquences

- Un rappel ne se « ferme » pas à la main : il part quand Alex note l'enregistrement, l'indexation, le départ, ou rattache le loyer. Un loyer arrivé sur un compte non lu reste rappelé tant qu'il n'est pas saisi.
- Les échéances d'assurance, d'entretien de chaudière ou de contrôle électrique n'ont pas de date propre sur la fiche : elles ne sont pas rappelées. Elles peuvent se suivre comme un document de Documents avec sa date d'expiration, relié au bien.

## Alternatives écartées

- **Une notification par rappel** : le loyer qui ne se voit pas est souvent un faux manque (compte non lu) ; il sonnerait pour rien.
- **Une tâche par rappel** : il faudrait la fermer en plus de corriger la cause.
