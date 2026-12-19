# `src/domains/journal` — module Journal et habitudes (lot 5)

Les habitudes du jour (cochées à la main ou seules d'après une règle) et un journal par jour : la journée notée par SYLAS, l'humeur et le texte d'Alex. Cahier des charges : [docs/cahier-des-charges/journal.md](../../../docs/cahier-des-charges/journal.md). Décision : [ADR 0029](../../../docs/decisions/0029-journal-et-habitudes.md).

TypeScript pur comme tout le cœur (ADR 0002). Le texte d'une entrée et la journée photographiée sont **chiffrés** (`encryptField`, contextes `journal:entry:<id>:text` et `journal:entry:<id>:facts`) ; l'humeur est un chiffre en clair. Rien ne part chez Claude ni dans une notification. L'import du Habits Tracker de Notion est dans `src/connectors/notion/habits.ts`.

## Fichiers

| Fichier      | Rôle                                                                                                                                                                                                                                                                                                                                | Pur ? |
| ------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----- |
| `format.ts`  | Humeurs, fréquence d'une habitude (« lun., mer., ven. », « 3 fois par semaine »), jour prévu ou non, série (jours ou semaines), réussite sur une période, règles automatiques (schéma, remplie ou non, phrase), titre d'une entrée ; mesures (schéma, heure après minuit, état), historique (périodes, cinq états, statistiques)    | oui   |
| `habits.ts`  | Habitudes : liste, tableau (état du jour, série, réussite sur 30 jours, 14 derniers jours), création, modification, ordre, arrêt ; coche d'Alex ; coches automatiques ; import de Notion ; jours prévus (`planned_weekdays`, 0058), à part de la fréquence ; mesures notées (`setHabitMeasure`) et historique (`habitHistoryViews`) | non   |
| `entries.ts` | Journal : lecture (texte déchiffré), jours écrits, humeurs des 30 derniers jours, journée rassemblée (`gatherDay`) ou photographiée (`captureDay`), écriture (`saveEntry`), « écrit aujourd'hui ? »                                                                                                                                 | non   |

## Tables (migration 0019)

| Table             | Contenu                                                                                                                                                                                                                        |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `habits`          | Nom, ordre, fréquence (`daily`, `weekdays`, `weekly`), jours, fois par semaine, règle automatique (JSON validé), mesure et cible (JSON validé, 0065), source (`sylas`, `notion`) et identifiant Notion, arrêtée                |
| `habit_measures`  | Plan unique 23 (0065) : une valeur par habitude et par jour — pages, minutes, ou minutes depuis minuit de la soirée pour le dernier écran (00 h 15 = 1455) — notée par Alex. Les minutes d'Apple Santé n'y sont jamais copiées |
| `habit_checks`    | Une coche par habitude et par jour : faite ou non, posée par Alex, par une règle ou par l'import                                                                                                                               |
| `journal_entries` | Une entrée par jour, rattachée à un élément `journal_entry` : humeur (1 à 5), texte chiffré, journée photographiée chiffrée et son heure, première écriture                                                                    |

## Événements

- **Émis** : `journal.entry_written` (première écriture ou non), `journal.day_captured` (automatique ou non), `habit.checked` (faite, source), `habit.changed`, `habit.measured` (effacée ou non), `import.notion_habits_completed` (nombres), plus `item.*`. Jamais un texte, un nom d'habitude ou une humeur.
- **Audit** : `journal.habit_saved`, `journal.habit_archived` ; `health.record_viewed` (`page: habitudes`, sans valeur) à chaque lecture des minutes d'Apple Santé par l'historique ; `imports.notion_applied` (`kind: "habits"`) pour l'import.
- **Écoutés** (règles de `src/automations/sport-reminders.ts`) : `sport.workout_recorded` et `health.metrics_received` → « Habitudes cochées seules » ; la règle « Journal du soir » est programmée (21 h 30).

## Règles

- On coche aujourd'hui ou l'un des 60 derniers jours, jamais l'avenir ; une coche d'Alex n'est jamais remplacée par une règle (`ON CONFLICT DO NOTHING` côté règle).
- La journée photographiée (rendez-vous, lieux, séances faites, tâches faites, habitudes) n'est prise qu'une fois automatiquement ; « Mettre à jour la journée » la reprend.
- On n'écrit pas le journal d'un jour à venir.

## Limites

- Le texte n'est pas cherchable (voulu) : seul le titre daté de l'élément l'est.
- Pas de reconfirmation d'identité pour le journal (usage quotidien) : la session suffit (ADR 0029).
