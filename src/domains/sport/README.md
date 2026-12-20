# `src/domains/sport` — module Sport (lot 5)

Le journal de toutes les séances (Apple Santé, arrivée à la salle, saisie), la rotation des séances de salle, la forme du jour, les objectifs, records et médailles, le matériel et son entretien, et l'affichage de Strava. Cahier des charges : [docs/cahier-des-charges/sport.md](../../../docs/cahier-des-charges/sport.md). Décision : [ADR 0028](../../../docs/decisions/0028-sport-apple-sante-et-strava.md).

TypeScript pur comme tout le cœur (ADR 0002). Les mesures d'Apple Santé (sommeil, VFC, pouls au repos, poids, pas, pleine conscience, énergie active) appartiennent au module **Santé** (`src/domains/health/metrics.ts`, chiffrées) : ce module les y range à la réception et n'en garde lui-même que la forme du jour (un niveau et des raisons). Le connecteur Strava est dans `src/connectors/strava.ts` (+ `strava/api.ts`, `sport-accounts.ts`).

**Rien de ce module ne part chez Claude.** Les données de l'API Strava ne deviennent jamais des éléments et ne sont gardées que 7 jours (accord de l'API Strava) ; l'archive Strava d'Alex, elle, est importée comme des séances (ADR 0028, complément du 17 décembre).

## Fichiers

| Fichier              | Rôle                                                                                                                                                                                                                        | Pur ? |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----- |
| `format.ts`          | Les 17 sports, nom d'Apple Santé → sport (`normalizeSport`), durées (« 1 h 05 »), distances (« 8,2 km »), allure ou vitesse, titre d'une séance, ressentis, jours de la semaine                                             | oui   |
| `health-export.ts`   | `parseHealthExport` : envoi de Health Auto Export (formats v1 et v2) → séances et mesures par jour (unités converties, nuit comptée au jour du réveil, bornes) ; identifiant synthétisé quand l'app n'en donne pas          | oui   |
| `rotation.ts`        | Ordre de la rotation, séance suivante, plan du jour (prévue, prochaine, repos, faite)                                                                                                                                       | oui   |
| `readiness.ts`       | Règles de la forme du jour (`READINESS_RULES`), `computeReadiness`, libellés sans chiffre, version allégée par défaut                                                                                                       | oui   |
| `progress.ts`        | Progrès d'un objectif de volume, résultat d'une course, records, médailles (paliers, prochaines), volume par semaine, série de semaines actives                                                                             | oui   |
| `workouts.ts`        | Séances : lecture et filtres, faits pour les calculs, état de la rotation, saisie, correction, confirmation, écart, retrait ; arrivée à la salle (`recordArrival`) ; séances d'Apple Santé (`upsertHealthWorkouts`, fusion) | non   |
| `apple-health.ts`    | `ingestHealthExport` : un envoi, en une transaction (séances, mesures chiffrées, reçu sans contenu, événements) ; reçus gardés 60 jours                                                                                     | non   |
| `plan.ts`            | Réglages (jours d'entraînement, forme du jour), séances de la rotation, compétences de calisthenics et leurs étapes                                                                                                         | non   |
| `goals.ts`           | Objectifs (élément `goal`), évaluation, médailles gagnées, records notés sur la séance                                                                                                                                      | non   |
| `equipment.ts`       | Matériel (vélos, chaussures), kilomètres calculés, entretiens (intervalle, état, tâche de rappel, « c'est fait »)                                                                                                           | non   |
| `readiness-store.ts` | Forme du jour calculée et gardée (`sport_readiness`), notification déjà faite                                                                                                                                               | non   |
| `tracks.ts`          | Traces GPS : lecture GPX, TCX et FIT (sans dépendance), allègement, distance et dénivelé, forme stockée                                                                                                                     | oui   |
| `strava-archive.ts`  | Archive Strava d'Alex : `activities.csv` (dates anglaises ou françaises, colonnes en double), filtre par sport                                                                                                              | oui   |
| `treks.ts`           | Section Trek : import de l'archive (rejouable, rapproché d'Apple Santé), trace chiffrée, liste des treks, regrouper, séparer, compagnons                                                                                    | non   |
| `strava.ts`          | Cache d'affichage de Strava : lecture (7 jours), écriture par le connecteur, purge, lien vers une activité                                                                                                                  | non   |
| `overview.ts`        | Plan unique 39 : sections (salle, course, trek, autres), périodes de 7, 28 ou 90 jours, statistiques (mesure absente = `null`), prévu et réalisé, progression                                                               | oui   |
| `sections.ts`        | Plan unique 39 : données d'une section (aperçu, séances) pour les pages Salle, Course et Autres                                                                                                                             | non   |

## Tables (migration 0018)

| Table                   | Contenu                                                                                                                                                                                                                                                |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `workouts`              | Une séance par élément `workout` : sport, nom d'origine, source, état (`done`, `pending`), identifiant d'Apple Santé (unique) et ceux des copies (`health_alias_ids`, plan 39), mesures, arrivée et lieu, rotation, ressenti, notes, matériel, records |
| `sport_settings`        | Une ligne : jours d'entraînement (1 = lundi), forme du jour activée                                                                                                                                                                                    |
| `sport_routines`        | Séances de la rotation : ordre, nom, contenu, version allégée, retirée                                                                                                                                                                                 |
| `sport_skills`          | Compétences : étapes (de la plus facile à la plus dure), étape maîtrisée, notes                                                                                                                                                                        |
| `sport_skill_steps`     | Date à laquelle chaque étape a été franchie                                                                                                                                                                                                            |
| `sport_goals`           | Objectif rattaché à un élément `goal` : volume (sport, mesure, cible, période) ou course (jour, distance, temps visé), séance du résultat, état                                                                                                        |
| `sport_medals`          | Médailles gagnées (code `famille-palier`), séance qui l'a fait gagner                                                                                                                                                                                  |
| `sport_equipment`       | Vélos et chaussures : compteur de départ, par défaut (un par sorte), matériel Strava relié, objet de l'inventaire relié (`inventory_item_id`, plan 39), retiré                                                                                         |
| `sport_maintenance`     | Entretiens : intervalle en km, dernière fois (jour et compteur), tâche de rappel reliée                                                                                                                                                                |
| `sport_readiness`       | Forme du jour : niveau (`good`, `fair`, `low`, `unknown`), raisons génériques, calcul et notification                                                                                                                                                  |
| `apple_health_receipts` | Envois reçus : nombres seulement (séances créées et mises à jour, mesures, ignoré), nom de l'automatisation                                                                                                                                            |
| `strava_activities`     | Cache Strava : activités (nom, sport, début, distance, durée, dénivelé, kudos, matériel), lues il y a 7 jours au plus                                                                                                                                  |
| `strava_gear`           | Cache Strava : matériel (vélo ou chaussures) et son compteur                                                                                                                                                                                           |
| `workout_tracks`        | (migration 0043) Trace d'une séance, chiffrée, 2 000 points au plus ; d'où elle vient (archive Strava, Apple Santé)                                                                                                                                    |
| `treks`, `trek_days`    | (migration 0043) Un trek de plusieurs jours (élément `trek`) et ses jours, une séance par jour                                                                                                                                                         |

Les mesures sont dans `health_metrics` (module Santé, même migration).

## Événements

- **Émis** : `sport.workout_recorded` (source, sport, par où : Apple Santé, confirmation, saisie), `sport.arrival_noted`, `sport.workout_dismissed`, `sport.workout_changed` (champs changés ; `duplicate_source` quand une copie complète une séance), `sport.health_received` (nombres), `sport.goal_achieved`, `sport.medal_earned` (code), `sport.record_set` (sortes), `sport.skill_progressed` (étape), `sport.maintenance_done` (automatique ou non), `sport.strava_archive_imported` (nombres), `sport.trek_changed` (nombre de jours), `health.metrics_received` (nombre et sortes de mesures), plus `item.*` et `connector.sync_*`. Jamais une mesure, un nom de séance ou une note.
- **Audit** : `sport.settings_changed`, `sport.routine_*`, `sport.skill_*`, `sport.equipment_saved`, `sport.equipment_retired`, `sport.maintenance_saved`, `sport.strava_app_saved`, `sport.strava_connected`, `sport.strava_disconnected` ; `health.record_viewed` à l'ouverture de Santé › Mesures.
- **Écoutés** (règles de `src/automations/sport-reminders.ts`) : `sport.workout_recorded` → « Séance enregistrée seule » (records, médailles, objectifs) ; `health.metrics_received` → « Séance adaptée à la forme ».

## Parcours d'une séance de salle

1. En arrivant, le Raccourci poste sur `/api/capture/sport` : `recordArrival` note une séance `pending` avec la séance suivante de la rotation (une seule par visite de 3 heures).
2. Après la séance, Health Auto Export envoie la séance de la montre : `upsertHealthWorkouts` la fusionne avec l'arrivée (notée jusqu'à 4 h avant son début, ou 30 min après) → `done`, mesures de la montre, rotation gardée.
3. Sans montre : « Séance faite » (`confirmWorkout`) ou « Pas de séance » (`dismissWorkout`, la rotation n'avance pas).
4. `sport.workout_recorded` → la règle « Séance enregistrée seule » note les records, les médailles et les objectifs atteints (notifiés si la séance a moins de 3 jours).

## Même activité, deux sources (plan 39)

Garmin Connect et l'iPhone écrivent la même activité dans Apple Santé sous deux identifiants. `upsertHealthWorkouts` reconnaît une séance déjà reçue du même sport (ou « autre »), commencée à 10 minutes près (`DUPLICATE_START_MINUTES`) et de durée proche (`sameActivity`) : l'identifiant de la copie va dans `health_alias_ids`, ses mesures ne comblent que les vides. Aux envois suivants, la copie ne fait que combler, et la source d'origine n'efface pas ce que la copie a apporté.

## Limites

- Sans Health Auto Export (ou l'iPhone verrouillé), rien n'arrive ; la saisie reste possible.
- Une séance de musculation reçue sans arrivée ne prend la rotation que si elle dure au moins 20 minutes, une par jour.
- La forme du jour n'est pas un avis médical : trois règles simples, coupables dans Sport › Plan.
- Le matériel ne compte que les séances de SYLAS (le compteur de Strava est affiché à côté, jamais gardé).
