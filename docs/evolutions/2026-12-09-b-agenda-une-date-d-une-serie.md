# 2026-12-09 — B — Agenda : supprimer une seule date d'une série

## Périmètre

Agenda : supprimer un événement répété ne supprime plus forcément toute la série. Aucune migration, aucune nouvelle dépendance.

## Ce qui a changé

- **Fiche d'un événement répété** : un encadré « Supprimer » propose la date (celle du bloc cliqué dans l'agenda ou au cockpit, sinon la prochaine) et trois choix : _cette date seulement_, _cette date et les suivantes_, _toute la série_.
- **iCalendar** (`cutSeries`, `src/domains/calendar/ics.ts`) :
  - une date seule devient un `EXDATE` (au fuseau de la série) ; si elle avait été déplacée ou modifiée sur l'iPhone, son exception part avec elle ;
  - « et les suivantes » pose `UNTIL` sur la règle (la veille pour une journée entière, une seconde avant sinon, en UTC comme le veut la RFC 5545), retire `COUNT`, les exceptions et les dates ajoutées (`RDATE`) qui tombent après ;
  - couper à partir de la première date supprime la série ;
  - le reste de l'objet ne bouge pas (alarmes, invités), la séquence monte.
- **Envoi** : comme toute modification faite dans SYLAS, par la boîte d'envoi, avec contrôle de version (ETag) ; Apple Calendar reçoit la série modifiée.
- **Route** : `DELETE /api/calendar/events/:id?occurrence=<début ISO>&portee=this|following|all` (sans paramètre : toute la série, comme avant).
- **Liens** : un bloc d'une série dans l'agenda et au cockpit ouvre la fiche sur sa date (`?occurrence=`).

## Tests

- Unitaires (`calendar-series-cut.test.ts`) : une date, une date déplacée et son exception, « et les suivantes » (UNTIL remplace COUNT), la première date, une série de journées entières, une date hors série refusée.
- Intégration (`calendar.integration.ts`) : contre le faux serveur CalDAV, EXDATE puis UNTIL envoyés, relus à l'identique, la première date qui emporte la série, refus d'une date hors série et d'un événement simple, événement `item.updated` (« recurrence »).
- Bout en bout (socle) : la fiche ouverte sur la deuxième date d'une série la propose, la supprime seule ; axe sans violation.

## Reste à faire

- Changer l'horaire d'une seule date d'une série (exception `RECURRENCE-ID`) : toujours dans Apple Calendar.
