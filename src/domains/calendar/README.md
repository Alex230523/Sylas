# `src/domains/calendar` — module Agenda (lot 1)

Copie locale des calendriers d'Apple Calendar (iCloud CalDAV) et de Parasport Manager, changements faits dans SYLAS envoyés vers iCloud avec contrôle de version. Cahier des charges : [docs/cahier-des-charges/agenda.md](../../../docs/cahier-des-charges/agenda.md) ; décision : [ADR 0014](../../../docs/decisions/0014-agenda-deux-sens.md).

## Fichiers

| Fichier              | Rôle                                                                                                                                                                                                                                                                                                                                          |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `remote.ts`          | Le « port » : interface `CalendarRemote` attendue d'un serveur (liste, lecture, écritures conditionnelles), `CalendarAuthError`                                                                                                                                                                                                               |
| `ics.ts`             | iCalendar avec ical.js : lecture, fuseaux, déroulé des séries, création, modification qui préserve le reste, empreinte, découpe d'un flux ; retirer une date d'une série (EXDATE) ou l'arrêter avant une date (UNTIL) : `cutSeries` ; rappels d'une invitation (`eventReminderMinutes`, plan unique 19)                                       |
| `calendars.ts`       | Calendriers : liste, découverte (`syncCalendarList`), réglages (contexte, synchronisé, par défaut), choix du calendrier d'écriture                                                                                                                                                                                                            |
| `events.ts`          | Événements : copie d'un objet reçu, archivage, création/modification/suppression locales (boîte d'envoi), occurrences, lectures ; supprimer une date d'une série ou la suite (`deleteOccurrence`)                                                                                                                                             |
| `sync.ts`            | Lecture incrémentale (`pullCalendars`, `reconcileCalendar`) et envoi (`pushOutbox`, une transaction par changement)                                                                                                                                                                                                                           |
| `shared-calendar.ts` | Lot 16 : l'espace « Calendrier » des proches — calendriers partagés par Alex (`setCalendarShared`), événements visibles (titre, moment, lieu, calendrier ; jamais les notes ni les invités)                                                                                                                                                   |
| `flow.ts`            | Périodes de flow (17 décembre 2026) : blocs récurrents gardés dans SYLAS (jamais envoyés à Apple Calendar, jamais « déjà pris »), tâches rangées un jour donné, propositions pour les remplir (`planFlowFills`, `chooseFlowTasks` pur)                                                                                                        |
| `placed.ts`          | Carnet commun (29/12/2026) : `listPlacedTasks` (tâches déjà placées à partir d'aujourd'hui : créneau, période de flow ou jour seul), `doneTaskSlots` (créneaux d'une tâche faite)                                                                                                                                                             | non |
| `overlaps.ts`        | Chevauchements acceptés (plan unique 15) : garder une paire « cette fois », réactiver l'alerte, paires gardées d'une semaine, rendez-vous flexibles (habitude, sport) ; propositions d'Aujourd'hui ignorées (plan unique 16)                                                                                                                  |
| `outbox.ts`          | Suivi de la boîte d'envoi (attente, échec, conflit) et « Réessayer » ; envois en échec ou en conflit (plan unique 16)                                                                                                                                                                                                                         |
| `circles.ts`         | Plan unique 03 : cercles du carnet (partenaire, famille, ami) → Couple, Famille, Amis ; rangement sûr (`contextFromPeople`) et suggestions avec motif (`circleSuggestions`), partagés par la règle « casquettes-perso » et la fiche d'un rendez-vous                                                                                          |
| `event-links.ts`     | Plan unique 03 : casquette choisie par Alex (prioritaire), habitude reliée, personnes d'un rendez-vous et rendez-vous d'une personne ; rien ne part vers Apple Calendar                                                                                                                                                                       |
| `participants.ts`    | Communication V7, C8 : participants d'une occurrence — réponse à l'invitation, présence effective, rencontre, séparées ; invités du calendrier (`eventAttendees` de `ics.ts`) et personnes reliées proposés sans écriture ; relevé en lot après l'événement (`confirmParticipants`) ; dernière rencontre confirmée ; rien vers le fournisseur |

L'adaptateur CalDAV réel est dans `src/connectors/caldav/remote.ts` (tsdav) ; les connecteurs dans `src/connectors/icloud-caldav.ts` et `pcm-calendar.ts`.

## Tables (migration 0009)

| Table                  | Contenu                                                                                                                                                          |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `calendars`            | Un calendrier par connecteur et adresse : nom, couleur, contexte, synchronisé, modifiable, par défaut, ctag                                                      |
| `calendar_events`      | Un objet iCalendar par événement (clé = `items.id`) : adresse, UID, ETag, objet complet, début/fin, état de synchronisation ; habitude reliée (`habit_id`, 0058) |
| `calendar_occurrences` | Occurrences calculées (fenêtre −90 / +400 jours), titre propre d'une occurrence modifiée                                                                         |
| `calendar_outbox`      | Changements à envoyer : opération, objet, ETag de base, état, essais, prochain essai                                                                             |

Migration 0044 : `flow_blocks` (nom, jours ISO, début, fin, casquette, « SYLAS propose », retrait) et `flow_tasks` (une tâche, sa période et son jour ; une seule période à la fois).

Lot 16 (migration 0038) : `calendars.shared_with_members`, faux par défaut — les calendriers qu'Alex partage avec les proches qui ont l'espace « Calendrier ».

## Cycle d'un changement fait dans SYLAS

```
Alex modifie un événement
  └─ events.ts (une transaction) : élément + calendar_events (pending_update) + occurrences
                                    + calendar_outbox (fusionné avec un changement en attente) + journal
worker (30 s, ou réveil LISTEN) → runConnectorPush → sync.ts:pushOutbox
  └─ PUT If-Match: <ETag>   ── 2xx → ETag mis à jour, état « synced », calendar.change_pushed
                            ── 412 → relecture : même contenu ? envoyé : version iCloud gardée + notification
                            ── 404 → supprimé ailleurs : copie archivée + notification
                            ── 403 → calendrier en lecture seule + notification
                            ── réseau → nouvel essai (1, 2, 4… 60 min), « en échec » après 10
```

## Événements émis

`item.*` (socle), `calendar.change_queued`, `calendar.change_pushed`, `calendar.change_conflicted { reason }`, `calendar.change_failed`, `member.calendar_shared { shared }` (lot 16), `flow.block_changed { change, days }`, `flow.task_assigned`, `flow.task_removed` (sans titre ni horaire). Notifications « Agenda : … » en cas de conflit ou d'échec. Un conflit sur une modification ou une suppression se tranche depuis la fiche de l'événement (`eventConflict`, `resolveConflict` dans `events.ts`, route `POST /api/calendar/events/[id]/conflit`) : la ligne de la boîte d'envoi passe à `done` avec `last_error` = `resolved_theirs` ou `resolved_mine`, et l'audit note `calendar.conflict_resolved`.

## Tests

`tests/unit/calendar-ics.test.ts` (fuseaux, séries, aller-retour, flux), `tests/integration/calendar.integration.ts` (faux serveur `tests/support/fake-calendar.ts` : lecture, envoi, fusion, conflits, réponse perdue, pannes, lecture seule, connecteurs, flux PCM), `tests/integration/caldav.integration.ts` (Radicale réel).

**Priorité d'une casquette de rendez-vous (plan unique 03).** Le choix d'Alex (`calendar.event.set_context`), puis le calendrier qui a sa casquette (« Teuf » → Amis, appliqué aussi aux calendriers nouvellement synchronisés), puis le cercle des invités connus. La synchronisation ne réécrit plus la casquette ni les métadonnées d'un rendez-vous déjà connu ; changer la casquette d'un calendrier ne touche pas un rendez-vous rangé à la main.
