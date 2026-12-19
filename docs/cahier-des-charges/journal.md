# Journal et habitudes

| Lot | Difficulté | Urgence | État                       | Identifiant |
| --- | ---------- | ------- | -------------------------- | ----------- |
| 5   | 2/5        | 2/5     | Livré, en recette (lot 05) | `journal`   |

Les habitudes du jour et un journal pré-rempli avec la journée vécue.

## Fonctionnalités

- Habitudes du jour. — **Livré** ([ADR 0029](../decisions/0029-journal-et-habitudes.md)) : chaque jour, certains jours ou un nombre de fois par semaine ; série, réussite sur 30 jours, 14 derniers jours ; ordre choisi ; cochées dans le journal du jour ou depuis le cockpit (60 jours en arrière au plus). Une habitude peut se cocher seule (séance de sport, nuit assez longue, pas, pleine conscience) ; une coche d'Alex gagne toujours.
- Habitudes d'Alex créées le 17 décembre 2026 (migration 0049), chaque jour : « Méditation 15 min » (cochée seule par les minutes de pleine conscience), « Course 20 min » (par une séance de course d'au moins 20 minutes, d'Apple Santé), « Salle » (par une séance de musculation, dont l'arrivée à la Basic-Fit confirmée), « Lecture 10 pages », « Sommeil 7 h » (par la nuit), « +1 social ». Strava ne coche rien : son accord d'API interdit de garder ses données hors de l'affichage ([ADR 0028](../decisions/0028-sport-apple-sante-et-strava.md)). Les habitudes s'affichent aussi dans la Santé. — **Livré**.
- Journal pré-rempli (séances, lieux, rendez-vous). — **Livré** : la journée (rendez-vous, lieux, séances, tâches faites, habitudes) est photographiée le soir ou à la première écriture, chiffrée ; « Mettre à jour la journée » la reprend. Journal d'un jour passé : `/journal/AAAA-MM-JJ`.
- Humeur. — **Livré** : cinq niveaux, bande des 30 derniers jours, entrées des 60 derniers jours.

## Données et connecteurs

Saisie dans SYLAS ; faits de la journée lus dans l'Agenda, le Sport et les Tâches ; mesures d'Apple Santé pour les habitudes cochées seules. **Import Notion** : le Habits Tracker seulement (`npm run import:notion -- --habitudes <id>`, [importer-depuis-notion.md](../runbooks/importer-depuis-notion.md)) ; le Daily Journal n'est pas importé (choix d'Alex).

## Automatisations

| Automatisation           | Déclencheur → résultat                                                                                                                                                | Lot | État  |
| ------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --- | ----- |
| Habitudes cochées seules | 22 h, ou dès qu'une séance ou des mesures arrivent → les habitudes dont la règle est remplie (aujourd'hui ou hier) se cochent ; une coche d'Alex n'est jamais touchée | 5   | Livré |
| Journal du soir          | 21 h 30 → la journée est photographiée ; si rien n'est écrit, une notification sans contenu invite à écrire                                                           | 5   | Livré |

## Éléments

Types inscrits dans la table `items` (catalogue `src/lib/items/kinds.ts`) : `journal_entry` (Journal), titré par la date seule (« Journal du 3 décembre 2026 »).

## Liens avec les autres modules

Agenda (rendez-vous du jour), Sport (séances, arrivées à la salle, habitudes cochées seules), Santé (nuit, pas, pleine conscience pour les règles, jamais affichés dans le journal), Tâches (tâches faites), Cockpit (habitudes du jour, journal écrit ou à écrire), Voyages et Hall of Fame (plus tard).

- Plan unique 23 : une habitude peut se **mesurer** — pages ou minutes par jour, ou heure du dernier écran — avec la cible choisie par Alex (aucune imposée). Saisie depuis Aujourd'hui, la Santé ou le journal d'un jour ; minutes de pleine conscience lues dans Apple Santé seulement après reconfirmation. L'historique distingue fait, à moitié, pas fait, mesure absente et pas prévu, et montre trois graphes avec unités. Pas d'import iPhone pour l'heure du dernier écran (saisie). — **Livré**.
- Plan unique 03 : des jours prévus par habitude (Salle lundi, mercredi, vendredi), à part de la fréquence (sa série ne change pas) ; un rendez-vous relié à une habitude la coche depuis la fiche, Aujourd'hui ou la Santé ; le titre d'un rendez-vous ne fait plus qu'une suggestion. Une seule coche par habitude et par jour, et une coche d'Alex prime sur Apple Santé.

## Notes

Le texte et la journée photographiée sont chiffrés ; l'humeur est un chiffre en clair. Pas de reconfirmation d'identité pour écrire (l'usage est quotidien) ; rien ne part chez Claude ni dans une notification ; le texte n'est pas cherchable. Le journal technique de SYLAS (événements, audit) est sous Réglages › Journaux.

## Points ouverts

- Photos du jour, lieux de voyage et souvenirs : avec les Voyages et le Hall of Fame.

## Contrat du module

Détail technique : [src/domains/journal/README.md](../../src/domains/journal/README.md).

- **Tables** (migration 0019) : `habits`, `habit_checks`, `journal_entries` ; `habits.measure` et `habit_measures` (0065).
- **Événements émis** : `journal.entry_written`, `journal.day_captured`, `habit.checked`, `habit.changed`, `habit.measured`, `import.notion_habits_completed`, plus `item.*`.
- **Événements écoutés** : `sport.workout_recorded` et `health.metrics_received` (« Habitudes cochées seules »).
- **Écrans** : `/journal` (aujourd'hui), `/journal/[jour]`, `/journal/habitudes`, `/journal/historique`, panneau « Journal du jour » du cockpit.
- **Routes** : `/api/journal/[jour]` (+ `/journee`), `/api/journal/habitudes` (+ `/[id]`, `/[id]/deplacer`, `/[id]/coche`, `/[id]/mesure`).
- **Tests** : `tests/unit/journal-habitudes.test.ts`, `tests/integration/journal-habitudes.integration.ts`, `tests/integration/habitudes-mesures.integration.ts`, parcours E2E « lot-5 ».
- **Recette** : [VERIFICATION-05.md](../recette/VERIFICATION-05.md).
