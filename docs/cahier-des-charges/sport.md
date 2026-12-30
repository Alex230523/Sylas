# Sport

| Lot | Difficulté | Urgence | État                       | Identifiant |
| --- | ---------- | ------- | -------------------------- | ----------- |
| 5   | 3/5        | 3/5     | Livré, en recette (lot 05) | `sport`     |

Le journal de toutes les séances, la rotation des séances de salle, la forme du jour, les objectifs et le matériel.

## Fonctionnalités

- Journal de toutes les séances. — **Livré** ([ADR 0028](../decisions/0028-sport-apple-sante-et-strava.md)) : séances d'Apple Santé (Health Auto Export), arrivées à la salle confirmées, séances saisies ; filtres par sport et période ; fiche d'une séance (mesures, séance de la rotation, ressenti, notes, matériel, liens) ; une séance retirée ne revient pas.
- Plan : rotation des séances, skills calisthenics. — **Livré** : rotation A → B → C → D… qui avance sur les séances faites (une séance sautée ne la fait pas avancer), version allégée de chaque séance, jours d'entraînement ; compétences par étapes (« Tuck », « Advanced tuck »…), avec la date de chaque étape franchie.
- Bibliothèque et modèles de séance (plan unique 40). — **Livré** : exercices (variante, équipement, muscles principaux et secondaires, consignes) ; séance type détaillée (séries, cible en répétitions, secondes ou mètres, charge en kg ou lb, lest au poids du corps, repos, consignes), dupliquée, réordonnée, retirée ; chaque séance faite garde un instantané de son modèle, qu'une modification ultérieure ne touche pas ; saisie interrompue reprise sur l'appareil.
- Objectifs (courses, volume, records), statistiques, médailles. — **Livré** : objectifs de volume (séances, kilomètres ou heures sur une période, en avance ou en retard) et courses datées (réussies si une séance de la distance a lieu ce jour-là ou le lendemain) ; plan unique 43 : épreuve, compte à rebours, allure visée, étapes atteintes seules ou cochées, résultat confirmé (temps officiel), fiche `/sport/objectifs/[id]` et inscription au Hall of Fame sur option (désactivée par défaut) ; records (distance, durée, allure, dénivelé) ; médailles par paliers (séances, salle, course, vélo, marche, natation) ; temps d'entraînement par semaine sur 12 semaines ; totaux de l'année.
- Performances de salle (plan unique 41). — **Livré** : chaque série réelle (répétitions, secondes ou mètres ; charge en kg ou lb, lest au poids du corps), la dernière fois et les records par exercice et variante (charge maximale en kilos, répétitions à charge égale, meilleur volume par unité), corriger, ne pas compter ou retirer une série (tout se recalcule) ; silhouette face et dos des muscles principaux et secondaires avec équivalent texte ; séance suggérée expliquée par la rotation, groupe travaillé ces deux derniers jours signalé.
- Conseils facultatifs (plan unique 44). — **Livré** : option coupée par défaut ; une semaine proposée depuis l'historique, les objectifs, les jours d'entraînement et les séances autorisées, chaque suggestion expliquée et les données manquantes dites ; objectif proche allégé ; chevauchements évités ; prévisualisation, vérification, puis inscription tout ou rien dans l'agenda ; mode local seul, sans IA ni coût.
- Forme du jour. — **Livré** : nuit courte, variabilité cardiaque en baisse ou pouls au repos plus haut → version allégée proposée ; niveau et raisons sans chiffre hors de la zone santé ; pas un avis médical.
- Treks (17 décembre 2026). — **Livré** : Sport › Treks, avec les totaux (distance, dénivelé, jours de marche, nuits dehors), la carte de toutes les traces centrée sur la Belgique (survol : nom, kilomètres et date ; clic : la fiche), la liste, et les treks de plusieurs jours (étapes reliées, nuits en vert sur la carte et dans la liste). Fiche : distance, dénivelé, temps, calories, température, compagnons (Contacts). Sources : l'archive Strava ([importer-archive-strava.md](../runbooks/importer-archive-strava.md)) et la route envoyée par Apple Santé.
- Matériel. — **Livré** : vélos et chaussures, kilomètres comptés sur les séances, entretiens par intervalle de kilomètres, compteur de Strava affiché pour comparer. Plan unique 39 : relié à un objet de l'inventaire par son identifiant (rien n'est recopié, un objet par matériel actif, kilomètres affichés sur la fiche de l'objet) ; le matériel retiré reste listé avec ses kilomètres.
- Modèles de sortie et séances planifiées (plan unique 42). — **Livré** : footing, fractionné, tempo, sortie longue en blocs (durée ou distance, allure, répétitions, récupération) ; planifier une séance dans l'agenda depuis Sport (section puis « + » pour la bibliothèque filtrée) ou depuis une séance, une fois ou chaque semaine ; séance prévue ⇄ rendez-vous par le lien « Planifiée dans » ; rendez-vous générique sans détail vers Apple ; déplacement, annulation, séance libre ; séance de la montre rapprochée sans double compte.
- Sections et aperçu (plan unique 39). — **Livré** : onglets Aperçu, Salle, Course, Trek, Autres, Matériel ; aperçu sur 7, 28 ou 90 jours (volume, fréquence, distance, dénivelé, régularité, progression contre la période d'avant) ; prévu (jours d'entraînement) et réalisé ; une mesure absente est « non mesurée », jamais zéro.
- Conseil par IA (30 décembre 2026, ADR 0079). — **Livré (étapes 1 et 2)** : éteint par défaut ; une fois « Sport et forme » coché pour un fournisseur dans Réglages › IA, « Demander un conseil » envoie les faits des quatre dernières semaines (jamais Strava) et affiche un avis daté dans l'Aperçu (avis de la semaine, bilan), dans Salle (bilan de la dernière séance, prochaine séance proposée) et dans Course (écart à l'objectif, prochaines sorties). L'Aperçu propose aussi les séances à ajouter cette semaine, prises dans le catalogue d'Alex, à une heure libre : rien ne s'inscrit sans qu'il coche et confirme. Détail : `docs/evolutions/2026-12-30-b-conseil-sport-par-ia.md`.
- Importer des courses (29 décembre 2026). — **Livré** : bouton dans Course ; le fichier d'une sortie (.gpx, .tcx, .fit) crée la séance avec sa trace ou complète celle qui existe ; les courses vues chez Strava et pas encore gardées sont listées avec les jours restants ; Apple Santé et l'archive complète sont expliqués sur la même page. Détail : `docs/evolutions/2026-12-29-f-importer-des-courses.md`.
- Objectif de course relié (29 décembre 2026). — **Livré** : bouton « + Objectif » dans Course (nom, date, distance, objectif en allure par km ou en temps total, un seul choix pour tout Sport) ; le jour de la course dans l'agenda, tenu à jour dans les deux sens ; les mails qui citent la course proposés sur la fiche, reliés ou détachés d'un geste. Détail : `docs/evolutions/2026-12-29-e-objectif-de-course-relie.md`.
- Objectif réussi (30 décembre 2026). — **Livré** : quand un objectif est réussi (course confirmée dans le temps visé, ou volume atteint) et que son option Hall of Fame n'est pas cochée, SYLAS propose « Ajouter au Hall of Fame » ou « Plus tard » dans l'Aperçu, dans Course et sur la fiche. Détail : `docs/evolutions/2026-12-30-d-objectif-reussi-hall-of-fame.md`.
- Calisthénie (29 décembre 2026). — **Livré** : un onglet à part, entre Course et Trek. Une séance de calisthénie n'est plus comptée en Salle, même faite à la salle. La page montre ses séances, l'avancement de chaque figure (étapes maîtrisées, prochaine étape, date de la dernière), les figures à modifier sur place, un conseil de la semaine calculé par des règles locales (sans IA ni mesure de santé) et les objectifs de calisthénie. Une séance de calisthénie se planifie dans l'agenda (titre « Calisthénie », rien d'autre). **Pas encore** : le conseiller de la semaine (plan 44) ne propose toujours que Salle et Course.

## Données et connecteurs

- **Apple Santé** par **Health Auto Export** (app iOS, automatisation « REST API ») : séances et mesures, sur `POST /api/capture/sante` avec un jeton « Apple Santé ». Pas à pas : [brancher-apple-sante.md](../runbooks/brancher-apple-sante.md).
- **Basic-Fit** : automatisation « Arrivée » de Raccourcis sur `POST /api/capture/sport` avec un jeton « Sport ». Pas à pas : [raccourci-basic-fit.md](../runbooks/raccourci-basic-fit.md).
- **Strava** (application d'Alex, OAuth, lecture seule) : activités des 7 derniers jours et matériel, **affichés seulement** (cache de 7 jours, jamais chez Claude). Pas à pas : [brancher-strava.md](../runbooks/brancher-strava.md).

Lot 20 : montre **Garmin**. Séances, sommeil, pas et pouls au repos passent par Apple Santé (Garmin Connect y écrit ; la même séance écrite aussi par l'iPhone n'est comptée qu'une fois depuis le plan unique 39) ; la Body Battery et la variabilité cardiaque de la nuit arrivent par l'API personnelle de Garmin (connecteur `garmin`, toutes les six heures). Une valeur par jour et par mesure : Garmin passe devant Apple Santé pour ces deux mesures ([runbook](../runbooks/brancher-garmin.md)).

## Automatisations

| Automatisation            | Déclencheur → résultat                                                                                                                  | Lot | État  |
| ------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- | --- | ----- |
| Séance enregistrée seule  | Séance d'Apple Santé, arrivée confirmée ou saisie → records notés, médailles, objectifs mis à jour (notifiés), rotation avancée         | 5   | Livré |
| Séance adaptée à la forme | 9 h, ou dès que les mesures du matin arrivent, un jour d'entraînement → version allégée proposée (notification sans détail de santé)    | 5   | Livré |
| Entretien du matériel     | Kilomètres d'un vélo ou de chaussures (séances de SYLAS) à l'intervalle → tâche de rappel ; la cocher remet le compteur à zéro (8 h 05) | 5   | Livré |

L'arrivée à la salle (Raccourci) note une séance « à confirmer » avec la séance suivante ; la séance de la montre la confirme seule.

## Éléments

Types inscrits dans la table `items` (catalogue `src/lib/items/kinds.ts`) : `workout` (Séance ; elle porte l'instantané de sa séance type depuis le plan unique 40) ; un objectif est un élément `goal` (métadonnée `module: "sport"`). Les activités de Strava (API) ne sont **pas** des éléments ; celles de l'archive Strava d'Alex deviennent des séances (`workout`, source `strava_archive`), et un trek de plusieurs jours est un élément `trek`.

## Liens avec les autres modules

Santé (mesures chiffrées, forme du jour), Journal (séances et lieux de la journée, habitudes cochées seules), Tâches (entretien du matériel), Inventaire (matériel relié à un objet, plan unique 39), Cockpit (séance du jour et sa fenêtre — exercices, la dernière fois, forme du jour masquée sans reconfirmation, « Démarrer la séance » omis si elle est faite : plan unique 20 ; arrivée à confirmer), briefing du matin (« Séance prévue aujourd'hui », ajouté hors de Claude), Hall of Fame (médailles ; objectifs sur option depuis le plan unique 43, fiche reliée au trophée).

## Notes

Rien du sport ne part chez Claude. Les conseils facultatifs (plan unique 44) sont donc calculés sur place, par des règles écrites : aucune voie IA n'est conforme (sport et santé chez aucun fournisseur, Strava jamais dans une IA), et ce mode local est le seul, même si une IA est réglée ailleurs. Les séances ne sont pas chiffrées (ce sont des données de sport, cherchables) ; les mesures le sont (module Santé). Les notifications ne donnent jamais une mesure ni le nom d'une séance d'Apple Santé.

## Points ouverts

- Le niveau « Standard » de l'API Strava demande un abonnement Strava au développeur (Alex) depuis juin 2026 : sans lui, Strava reste débranché, le module marche sans.
- Segments : plus tard. Plan de course (étape 42), objectifs datés et Hall of Fame (étape 43) et semaine proposée (étape 44) : faits. La semaine proposée compte 60 minutes par séance de salle (une séance type n'a pas de durée). La comparaison avec la période d'avant est faite (étape 39).
- Le seuil « même activité » (10 minutes, durées proches) est à confirmer sur de vrais envois d'Alex.
- Médailles et records dans le Hall of Fame : avec ce module.

## Contrat du module

Détail technique : [src/domains/sport/README.md](../../src/domains/sport/README.md).

- **Tables** (migration 0018 ; `workouts.health_alias_ids` et `sport_equipment.inventory_item_id` depuis `202612201442_sport_apercu_materiel`) : `sport_settings`, `sport_routines`, `sport_equipment`, `workouts`, `sport_maintenance`, `sport_goals`, `sport_medals`, `sport_skills`, `sport_skill_steps`, `sport_exercises` et `sport_routine_exercises` (plan unique 40), `sport_sets` (plan unique 41), `sport_run_templates` (plan unique 42), `sport_goal_steps` (plan unique 43), `sport_readiness`, `apple_health_receipts`, `strava_activities`, `strava_gear` ; les mesures dans `health_metrics` (module Santé).
- **Événements émis** : `sport.workout_recorded`, `sport.arrival_noted`, `sport.workout_dismissed`, `sport.workout_changed`, `sport.health_received`, `sport.goal_achieved`, `sport.goal_confirmed` (plan unique 43), `sport.medal_earned`, `sport.record_set`, `sport.skill_progressed`, `sport.maintenance_done`, `sport.plan_changed` (plan unique 40), `health.metrics_received`, plus `item.*` et `connector.sync_*`.
- **Événements écoutés** : `sport.workout_recorded` (« Séance enregistrée seule », « Habitudes cochées seules »), `health.metrics_received` (« Séance adaptée à la forme », « Habitudes cochées seules »).
- **Écrans** : `/sport`, `/sport/seances`, `/sport/seances/[id]`, `/sport/plan`, `/sport/progres`, `/sport/objectifs/[id]` (plan unique 43), `/sport/conseils` (plan unique 44), `/sport/materiel`, Réglages › Sport, `/sante/mesures`, panneau « Sport » du cockpit.
- **Routes** : `/api/capture/sante`, `/api/capture/sport` (jetons) ; `/api/sport/seances` (+ `/[id]`, `/[id]/confirmer`, `/[id]/ecarter`), `/api/sport/rotation` (+ `/[id]`, `/[id]/deplacer`), `/api/sport/competences` (+ `/[id]`, `/[id]/etape`), `/api/sport/objectifs` (+ `/[id]`, `/[id]/resultat`, `/[id]/etapes/[stepId]`), `/api/sport/materiel` (+ `/[id]`), `/api/sport/entretiens` (+ `/[id]`, `/[id]/fait`), `/api/sport/reglages`, `/api/sport/conseils` (plan unique 44), `/api/sport/strava` (+ `/application`, `/retour`).
- **Connecteurs** : `src/connectors/strava.ts`, `strava/api.ts`, `sport-accounts.ts`.
- **Tests** : `tests/unit/sport.test.ts`, `tests/unit/treks.test.ts`, `tests/unit/sport-objectifs-43.test.ts`, `tests/unit/sport-conseils-44.test.ts`, `tests/integration/sport.integration.ts`, `tests/integration/sport-objectifs.integration.ts`, `tests/integration/sport-conseils.integration.ts`, `tests/integration/treks.integration.ts`, `tests/integration/strava.integration.ts` (faux Strava), parcours E2E « lot-5 » (Treks compris).
- **Recette** : [VERIFICATION-05.md](../recette/VERIFICATION-05.md).
