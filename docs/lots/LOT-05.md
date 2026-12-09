# Lot 05 — Sport et journal

- **Branche** : `lot-05-sport-journal` (partie de `lot-04-finances` : la pull request se fusionne **après** celles des lots 03 et 04)
- **Livré le** : 3 décembre 2026, pour recette
- **Modules** : Sport (difficulté 3/5, urgence 3/5), Journal et habitudes (difficulté 2/5, urgence 2/5)
- **Plan directeur** : « Le journal de toutes les séances, la rotation des quatre séances et les objectifs » ; « les habitudes du jour et un journal pré-rempli avec la journée vécue ». Sources : Apple Santé par Health Auto Export, Strava (affichage de ses propres données), Basic-Fit par un Raccourci à l'arrivée, Notion (Habits Tracker, Daily Journal).
- **Choix d'Alex au démarrage** : séances par **Apple Santé et Strava** ; la Basic-Fit **à l'arrivée** (Raccourci) ; de Notion, **les habitudes seulement** (le journal repart de zéro) ; journal **pré-rempli, avec un rappel le soir**.

## Périmètre livré

| Fonction                                                                                 | Où dans le code                                                                                                       | Où dans l'interface                               |
| ---------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------- |
| Séances et mesures d'Apple Santé (Health Auto Export), jeton « Apple Santé »             | `src/domains/sport/health-export.ts`, `apple-health.ts`, `workouts.ts`, `src/app/api/capture/sante`                   | Réglages › Sport, Sport › Séances                 |
| Mesures chiffrées dans le module Santé, écran en zone protégée                           | `src/domains/health/metrics.ts`, `measures.ts`                                                                        | Santé › Mesures                                   |
| Arrivée à la salle (Raccourci, jeton « Sport »), confirmée par la montre ou d'un clic    | `recordArrival`, `upsertHealthWorkouts` (`workouts.ts`), `src/app/api/capture/sport`                                  | Sport (Aujourd'hui), cockpit                      |
| Rotation des séances, version allégée, jours d'entraînement, compétences de calisthenics | `src/domains/sport/plan.ts`, `rotation.ts`                                                                            | Sport › Plan                                      |
| Forme du jour (nuit, VFC, pouls au repos) → version allégée proposée                     | `src/domains/sport/readiness.ts`, `readiness-store.ts`, règle « Séance adaptée à la forme »                           | Sport, cockpit, briefing, Santé › Mesures         |
| Objectifs (volume, course), records, médailles, volume par semaine                       | `src/domains/sport/progress.ts`, `goals.ts`, règle « Séance enregistrée seule »                                       | Sport › Progrès, Sport                            |
| Matériel (vélos, chaussures) et entretiens → tâche de rappel                             | `src/domains/sport/equipment.ts`, règle « Entretien du matériel »                                                     | Sport › Matériel                                  |
| Strava, affichage seulement (7 jours, jamais chez Claude), débranchement avec révocation | `src/connectors/strava.ts`, `strava/api.ts`, `sport-accounts.ts`, `src/domains/sport/strava.ts`, tâche `strava-cache` | Réglages › Sport, Sport, Sport › Matériel         |
| Habitudes (fréquences, séries, réussite), cochées à la main ou seules d'après une règle  | `src/domains/journal/habits.ts`, `format.ts`, règle « Habitudes cochées seules »                                      | Journal › Habitudes, Journal, cockpit             |
| Journal du jour : journée photographiée, humeur, texte chiffré, rappel du soir           | `src/domains/journal/entries.ts`, règle « Journal du soir »                                                           | Journal, `/journal/AAAA-MM-JJ`, cockpit           |
| Import du Habits Tracker de Notion                                                       | `src/connectors/notion/habits.ts`, `scripts/import-notion.ts --habitudes`                                             | (ligne de commande)                               |
| Journal technique de SYLAS déplacé                                                       | `src/app/(owner)/reglages/journaux`                                                                                   | Réglages › Journaux (`/journal` est celui d'Alex) |

## Décisions prises dans ce lot

- [ADR 0028](../decisions/0028-sport-apple-sante-et-strava.md) — Apple Santé tient le journal des séances (Health Auto Export, jeton « Apple Santé ») ; les mesures vont au module Santé, chiffrées ; l'arrivée à la salle prépare la séance, la montre la confirme ; la forme du jour est calculée par le worker et gardée sans chiffre ; Strava est seulement affiché (cache de 7 jours, jamais chez Claude, révocation au débranchement).
- [ADR 0029](../decisions/0029-journal-et-habitudes.md) — Habitudes dans SYLAS (une coche d'Alex gagne toujours sur une règle) ; une entrée par jour, texte et journée photographiée chiffrés, humeur en clair ; pas de reconfirmation pour écrire ; `/journal` devient le journal d'Alex.
- Les jetons de capture ([ADR 0015](../decisions/0015-jetons-de-capture.md)) gagnent deux portées : `sante` et `sport`.
- Le panneau « Journal » du cockpit (événements de SYLAS) s'appelle désormais « Événements ».

## Modèle de données

- **0018_sport** : `sport_settings`, `sport_routines`, `sport_equipment`, `workouts`, `sport_maintenance`, `sport_goals`, `sport_medals`, `sport_skills`, `sport_skill_steps`, `sport_readiness`, `health_metrics`, `apple_health_receipts`, `strava_activities`, `strava_gear` ; portées `sante` et `sport` des jetons ; fournisseur `strava` des applications OAuth.
- **0019_journal** : `habits`, `habit_checks`, `journal_entries`.
- Nouveaux événements : `sport.workout_recorded`, `sport.arrival_noted`, `sport.workout_dismissed`, `sport.workout_changed`, `sport.health_received`, `sport.goal_achieved`, `sport.medal_earned`, `sport.record_set`, `sport.skill_progressed`, `sport.maintenance_done`, `health.metrics_received`, `journal.entry_written`, `journal.day_captured`, `habit.checked`, `habit.changed`, `import.notion_habits_completed`.
- Nouvelles actions d'audit : `sport.settings_changed`, `sport.routine_*`, `sport.skill_*`, `sport.equipment_saved`, `sport.equipment_retired`, `sport.maintenance_saved`, `sport.strava_app_saved`, `sport.strava_connected`, `sport.strava_disconnected`, `journal.habit_saved`, `journal.habit_archived`.
- Cinq règles au centre d'automatisations (31 au total) : « Séance enregistrée seule », « Séance adaptée à la forme », « Entretien du matériel », « Habitudes cochées seules », « Journal du soir ».

Détail par table : [ARCHITECTURE.md](../ARCHITECTURE.md#modèle-de-données-lot-05), [src/domains/sport/README.md](../../src/domains/sport/README.md), [src/domains/journal/README.md](../../src/domains/journal/README.md).

## Nouvelles dépendances

Aucune. L'API Strava est appelée avec `fetch` ; Health Auto Export poste du JSON lu par le code existant.

## Mise à jour sur le NAS

Dans le dossier `deploy/` du NAS, après la fusion (lots 03 et 04 d'abord) et `git pull` :

1. `docker compose build` puis `docker compose up -d` (migrations 0018 et 0019). Aucun nouveau secret ni service.
2. Apple Santé : [brancher-apple-sante.md](../runbooks/brancher-apple-sante.md) (jeton « Apple Santé », deux automatisations dans Health Auto Export).
3. La salle : [raccourci-basic-fit.md](../runbooks/raccourci-basic-fit.md) (jeton « Sport », automatisation « Arrivée »).
4. Sport › Plan : la rotation (A, B, C, D), sa version allégée, les jours d'entraînement.
5. Habitudes : `npm run import:notion -- --habitudes <id>` ([importer-depuis-notion.md](../runbooks/importer-depuis-notion.md)), puis régler leurs fréquences et règles.
6. Facultatif : Strava ([brancher-strava.md](../runbooks/brancher-strava.md)), seulement avec l'abonnement Strava du développeur.

## Ce qui n'est volontairement pas dans ce lot

- **Daily Journal de Notion** : pas importé (choix d'Alex).
- **Plan de course** (séances vers un objectif), segments, comparaison de périodes : plus tard ; les objectifs de volume et de course couvrent le suivi.
- **Tension artérielle, glycémie** : pas lues dans les envois d'Apple Santé tant qu'Alex ne les mesure pas.
- **Médailles et records dans le Hall of Fame** : avec ce module (lot 6).
- **Outils sport et journal de l'assistant** : rien de ces modules ne part chez Claude (ADR 0028 et 0029).

## Limites connues

- Health Auto Export n'envoie que l'iPhone déverrouillé : la forme du jour attend le premier envoi du matin (la règle tourne aussi à 9 h).
- La forme du jour suit trois règles simples ; ce n'est pas un avis médical.
- Une séance de musculation reçue sans arrivée ne prend la rotation que si elle dure au moins 20 minutes (une par jour).
- Le matériel ne compte que les séances de SYLAS ; le compteur de Strava est affiché à côté, jamais gardé.
- Le niveau « Standard » de l'API Strava demande un abonnement Strava au développeur depuis juin 2026 ; sans lui, Strava reste débranché.
- ~~Les mesures n'ont pas de graphique.~~ Corrigé le 9 décembre 2026 : courbes du sommeil, de la VFC, du pouls au repos et du poids ([évolution](../evolutions/2026-12-09-d-graphiques-des-mesures.md)).

## Recette

Liste complète : [VERIFICATION-05.md](../recette/VERIFICATION-05.md).
