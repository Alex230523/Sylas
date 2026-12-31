# 31 décembre 2026 (a) — Strava : un rappel la veille du jour où une course ne sera plus visible

Demande d'Alex (29/12) : « Pour Strava, je veux que l'app essaye de garder les infos par tous les moyens. » Reste de la maquette validée « À valider · Courses gardées et relances », noté « pas encore fait » dans la note du 29/12 (f).

## Ce qui change

- **Automatisation « Courses Strava à garder »**, tous les jours à 18 h, allumée par défaut (Automatisations, module Sport). Si une course vue chez Strava ne sera plus visible dans les 30 heures et n'est pas dans le journal de SYLAS, une notification (aussi sur l'iPhone) renvoie vers Sport › Importer des courses. Une seule par jour, même lue.
- La page « Importer des courses » dit que ce rappel existe.

## Ce que le rappel ne contient pas

Ni nom de course, ni distance, ni date, ni nombre : rien du cache Strava n'est copié. Comme il dit quand même qu'une course existait chez Strava, il s'efface avec le cache, au bout de 7 jours (complément de l'ADR 0028).

## Technique

- `src/automations/sport-reminders.ts` (`remindUnkeptRuns`), `src/domains/sport/strava-kept.ts` (`leavingSoon`, pur), `src/domains/sport/strava.ts` (`purgeStravaCache` efface aussi les notifications de source `strava`).
- Catalogue et câblage : `src/automations/catalog.ts`, `builtin.ts`. Ni migration ni dépendance.

## Pas fait

- Le dépôt de l'archive Strava complète (`.zip`) dans la page : toujours une commande sur le Mac. Les fichiers du dossier `activities/` de l'archive dézippée peuvent déjà se déposer à plusieurs dans la page.

## Vérifié

- Unitaires : `tests/unit/strava-kept.test.ts` (la limite des 30 heures).
- Intégration : `tests/integration/strava-a-garder.integration.ts` (Strava coupé, course récente, vélo, course déjà gardée, un rappel sans rien du cache, une fois par jour, effacé au bout de 7 jours).
