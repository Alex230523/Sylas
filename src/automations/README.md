# `src/automations` — centre d'automatisations

Ce qui relie plusieurs modules : une automatisation lit un module par sa fonction publique et agit par celle d'un autre, sans toucher leurs tables. Depuis le lot 2, chaque automatisation est une **règle** « quand… alors… » du centre d'automatisations (`/automatisations`), avec son interrupteur, son horaire, son journal, « Tester » et « Lancer maintenant » ([ADR 0020](../../docs/decisions/0020-automatisations.md), [cahier des charges](../../docs/cahier-des-charges/automatisations.md)).

## Fichiers

| Fichier                 | Rôle                                                                                                                                                                                                                                                                                                                                                                                                               |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `catalog.ts`            | Catalogue des 36 règles de SYLAS (identifiant, nom, description, lot, modules, événements, horaire, interrupteur par défaut, usage de l'IA, action sortante) et des automatisations réglées ailleurs                                                                                                                                                                                                               |
| `builtin.ts`            | Ce que fait chaque règle de SYLAS : `onEvent` (un événement du journal), `onSchedule` (son horaire), `wakeOn` (événements qui avancent son passage)                                                                                                                                                                                                                                                                |
| `engine.ts`             | Le moteur : consommateur du journal (`processAutomationEvents`), règles programmées (`runDueAutomations`), essai à blanc (`testAutomation`), démarrage (`startAutomations`)                                                                                                                                                                                                                                        |
| `store.ts`              | Table `automation_rules` : catalogue installé, interrupteur, horaire choisi, règles d'Alex (créer, supprimer), « Lancer maintenant » ; journal `automation_runs`                                                                                                                                                                                                                                                   |
| `rules.ts`              | Règles d'Alex : déclencheurs permis, conditions, actions sûres (me prévenir, créer une tâche avec `{titre}`), phrase lisible — fichier pur                                                                                                                                                                                                                                                                         |
| `schedule.ts`           | Horaires (toutes les N minutes, chaque jour, chaque semaine) en heure de Bruxelles, prochain passage, description — fichier pur                                                                                                                                                                                                                                                                                    |
| `event-preparation.ts`  | Lot 1 : modèles de préparation et de suivi appliqués aux événements des 14 prochains jours (règle « Événement → préparation et suivi »)                                                                                                                                                                                                                                                                            |
| `plan-task.ts`          | Lot 1 : « Glisser une tâche dans un créneau » (événement, lien « Planifiée dans », jour prévu), aussi utilisé par les propositions de créneau                                                                                                                                                                                                                                                                      |
| `crm-history.ts`        | Lot 3 : « Historique des échanges » — mails et rendez-vous reliés aux personnes du CRM par leurs adresses (fonctions publiques de Mails et Agenda)                                                                                                                                                                                                                                                                 |
| `crm-reminders.ts`      | Lot 3 : anniversaires et relances des personnes suivies, tâche « Cadeau pour… » 3 semaines avant, préparation d'un rendez-vous une heure avant                                                                                                                                                                                                                                                                     |
| `health-reminders.ts`   | Lot 3 : rappels de prise SANS nom, stock bas (tâche « Racheter » et ligne de courses, une fois par épisode), rappels de vaccin (ADR 0024)                                                                                                                                                                                                                                                                          |
| `document-reminders.ts` | Lot 3 : « Documents qui expirent » (tâche « Renouveler », sans titre pour la santé) et ménage de la file d'import                                                                                                                                                                                                                                                                                                  |
| `finance-reminders.ts`  | Lot 4 : « Consentements bancaires » (14 jours avant la fin d'un accès, et compte à relier), « Revue mensuelle des finances » (première semaine du mois), « Rappels fiscaux » (calendrier de `src/domains/finances/fiscal.ts`)                                                                                                                                                                                      |
| `sport-reminders.ts`    | Lot 5 : « Séance enregistrée seule » (records, médailles, objectifs ; notifiés si la séance a moins de 3 jours), « Séance adaptée à la forme » (forme du jour, notification sans chiffre), « Entretien du matériel » (tâche à l'intervalle), « Habitudes cochées seules » (aujourd'hui et hier, une coche d'Alex gagne), « Journal du soir » (journée photographiée, rappel sans contenu)                          |
| `memory-reminders.ts`   | Lot 6 : « Réservation → tout se range » (mail « billet » lu par Claude Haiku sans outil, proposition validée par Alex), « Trophées automatiques » (trophée par événement, rattrapage et visites chaque matin ; notifiés seulement hors sport et de moins de 7 jours), « Idée du mois » (première semaine du mois), « Récap annuel » (31 décembre), « Carnet de voyage » (fin du voyage, après les photos d'Immich) |

## Le moteur

```
 journal d'événements ──► processAutomationEvents (consommateur « automations », réveil LISTEN)
                              │ pour chaque événement, chaque règle allumée qui l'écoute :
                              │   SAVEPOINT → onEvent → passage noté (une seule fois par règle et événement)
                              ▼
 chaque minute ─────────► runDueAutomations : règles dont next_run_at est passé ou run_requested_at posé
                              │   onSchedule → passage noté → prochain passage calculé
                              ▼
                          automation_runs (état, résumé sans contenu, éléments touchés)
```

- **Au démarrage du worker**, `startAutomations` installe le catalogue (`syncBuiltinRules` : nouvelles règles, noms à jour, règles retirées effacées) et place le curseur au bout du journal : une mise à jour ne rejoue pas l'historique.
- **Une règle en échec** n'arrête ni les autres ni la lecture du journal : son SAVEPOINT est annulé, son passage noté « échec », Alex prévenu (une fois par jour et par règle).
- **Module coupé** : une règle dont un module est coupé ne tourne pas.
- **Essai à blanc** (`testAutomation`) : la règle s'exécute avec `dryRun` dans une transaction toujours annulée, sur le dernier événement qui la concerne ou maintenant ; elle rend son résumé et des détails (titres), jamais gardés.
- **IA indisponible** (pas de clé, plafond atteint) : la règle note « rien à faire » avec la raison et repasse à son prochain horaire.

## Ajouter une règle de SYLAS

1. Une entrée dans `BUILTIN_RULES` (`catalog.ts`) : identifiant en français (`mail-vers-tache`), nom, description d'une phrase, lot, modules nécessaires, événements écoutés et/ou horaire, interrupteur par défaut, usage de l'IA (`ai`), et `outbound` si elle agit hors de SYLAS (coupée par défaut, dit sur sa carte).
2. Son gestionnaire dans `BUILTIN_HANDLERS` (`builtin.ts`) : `onEvent` et/ou `onSchedule`, idempotent, qui respecte `ctx.dryRun` (ne rien écrire, rendre `details`) et rend un résumé **sans contenu** (« 1 tâche créée depuis le mail »).
3. Les événements qu'elle écoute doivent porter dans leur charge utile ce dont elle a besoin pour décider (sans contenu) : catalogue `src/lib/events/catalog.ts`.
4. Tests : `tests/integration/automations.integration.ts` (une fois par événement, essai à blanc sans trace, module coupé).

## Règles

- Une automatisation ne fait jamais d'action **sortante** (mail, écriture dans une application ou dans Apple Calendar) sans validation d'Alex : elle crée une **proposition** (`src/domains/assistant/proposals.ts`). Exception assumée et affichée : « Ranger les newsletters » (archive chez le fournisseur, jamais de suppression), coupée par défaut. Seconde exception, choisie par Alex au lot 4 et réglée hors du moteur : le **classement des transactions** pose seul une catégorie dans Actual quand Claude est sûr, borné par un seuil de confiance et un plafond, et annulable ([ADR 0027](../../docs/decisions/0027-classement-par-claude.md)).
- Une automatisation est idempotente (un événement peut être relu, le worker repasse).
- Les règles d'Alex n'ont que deux actions (me prévenir, créer une tâche) : pas d'envoi, pas d'appel extérieur.
- Auteur des changements : `automation:<identifiant-de-la-règle>` (audit, liens, tâches créées).
- Exception livrée hors moteur : « Santé du système » (`src/lib/system/health.ts`), qui doit fonctionner même si le moteur est en panne.
