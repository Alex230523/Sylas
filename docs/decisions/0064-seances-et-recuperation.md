# 0064 — Santé : les lendemains de séance face aux autres jours

- **Date** : 2026-12-25
- **Statut** : Acceptée (Alex, le 25 décembre 2026 : « do it », après la proposition des deux rapprochements)
- **Lot** : hors lot

## Contexte

Le cahier des charges « Santé, Sport et objets connectés » demande de rapprocher les séances de sport et la récupération. Deux règles encadrent ce que SYLAS peut lire : les données de Strava sont un cache d'affichage de 7 jours qui n'entre jamais dans une analyse ([ADR 0028](0028-sport-apple-sante-et-strava.md)), et les mesures de santé ne sortent pas de la zone santé ([ADR 0024](0024-sante-chiffree.md)).

## Décision

- **Source des séances** : la table `workouts` seulement, c'est-à-dire les séances faites reçues d'Apple Santé (Garmin y écrit aussi), confirmées à la salle ou saisies. **Jamais `strava_activities`.** Seul le jour de la séance est lu : ni durée, ni intensité, ni fréquence cardiaque de séance.
- **Ce qui est comparé** : pour trois mesures du jour — la nuit qui suit (durée de sommeil), la VFC et le pouls au repos du lendemain — la moyenne des jours dont la veille portait une séance, face à la moyenne des autres jours de la période.
- **Au moins 5 jours mesurés de chaque côté**, sinon la ligne n'est pas affichée.
- **Aucune cause affirmée**, aucun seuil, aucun conseil : la page rappelle ce qui n'est pas pris en compte (heure, intensité, jour de la semaine).
- **Zone santé seulement** (Santé › Mesures, connexion récente, [ADR 0053](0053-connexion-recente-30-minutes.md)), calculé à l'affichage (`afterSessionSplit`, fonction pure), **jamais stocké**. Rien dans Sport, dans le coach, la forme du jour, un briefing, un outil d'agent, une IA ou l'espace des proches.

## Conséquences

- Une séance vue seulement dans Strava ne compte pas : il faut qu'elle arrive par Apple Santé ou soit saisie.
- Une séance tard le soir et une séance le matin comptent pareil.
- La forme du jour et le coach ne changent pas.

## Alternatives écartées

- **Lire le cache Strava** : interdit par ses conditions et par l'ADR 0028.
- **Par sport, par durée ou par intensité** : trop peu de jours par groupe avant plusieurs mois ; à revoir si Alex le demande.
- **Un score de récupération** : une interprétation que SYLAS ne donne pas.
