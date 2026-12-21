# 2026-12-21 — K — Communication V7, étape 06A : participants d'un événement (C8)

Première partie de l'étape 06 du chantier [Communication V7](../communication/README.md) : la section Participants de
la fiche d'un événement. L'activité de la fiche contact (C6 : chronologie, dernière rencontre, « Je l'ai croisé »)
suit en 06B.

## Ce qui change pour Alex

- La fiche d'un événement a une section **Participants**, pour **une occurrence** (une série propose ses dernières
  dates et les prochaines ; rien n'est jamais marqué pour toute la série).
- Par personne, **trois informations séparées** : la réponse à l'invitation (invité, accepté, refusé, peut-être, sans
  réponse), la présence effective (inconnue, suggérée, sur place, à distance, absent) et la rencontre (inconnue,
  croisé, pas croisé). « Croisé » ne se choisit qu'une fois la personne présente sur place.
- Les invités du calendrier qui sont dans le carnet et les personnes reliées à l'événement sont **proposés** avec
  la réponse du calendrier, sans rien écrire. Les invités hors carnet sont cités ; aucune fiche n'est créée.
- **Après l'événement**, « À confirmer » liste les personnes probables (pas celles qui ont refusé), toutes cochées :
  on décoche les exceptions, puis « Présents sur place », « Présents à distance » ou « Absents ». « Je les ai aussi
  croisés » n'existe pas pour un grand événement (plus de 12 personnes) ni pour un appel vidéo.
- **Ajouter une personne sans l'inviter** (invité de dernière minute, personne venue sans invitation).
- Rien ne part vers le calendrier : ni invitation, ni réponse, ni destinataire. Un événement annulé accepte une
  absence, jamais une présence. Le calendrier partagé des proches n'en montre rien.
- La dernière rencontre de la fiche contact et le tri « dernière rencontre » de l'annuaire ne bougent que sur
  « Croisé ».

## Technique

- Pas de migration : la table `calendar_participants` existe depuis l'étape 02.
- `src/domains/calendar/ics.ts` : `eventAttendees` (réponse PARTSTAT de chaque invité).
- `src/domains/calendar/participants.ts` : `participationOccurrence`, `startedOccurrences`, `occurrenceParticipants`,
  `confirmParticipants` (relevé en lot), `isVideoCall`, garde « événement annulé » dans `setParticipation`.
- Action `agenda.participation.confirm` (interdite aux agents) ; routes `/api/agenda/evenements/[id]/participants`
  et `/participants/releve`.
- `src/components/calendar/participants.tsx`, branché dans `/agenda/evenements/[id]`.
- Tests : `agenda-participants.integration.ts` (4), `calendar-ics.test.ts` (+1), `v7-agenda-participants.spec.ts` (3).

## Ce qui reste

- 06B (C6) : chronologie de la fiche, dernière rencontre confirmée, « Je l'ai croisé », lecture de la rencontre.
- Relevé de participation par une source fiable (aucune n'est branchée) ; doublons d'événements importés.
- La question « Tu avais invité cette personne. L'as-tu croisée sur place ? » de la file « À compléter » : étape 08.
