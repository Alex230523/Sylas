# 2026-12-21 — L — Communication V7, étape 06B : activité de la fiche contact et « Je l'ai croisé » (C6)

Seconde partie de l'étape 06 du chantier [Communication V7](../communication/README.md), après les participants d'un
événement ([note K](2026-12-21-k-v7-agenda-participants.md)).

## Ce qui change pour Alex

- **En tête de l'activité d'une fiche** : « Dernière rencontre confirmée » (date, lieu, occasion, lien vers la
  preuve) ou « Aucune rencontre confirmée », et à côté le « Dernier échange » avec sa date et sa source.
- **Une chronologie** : dix faits au plus dans l'aperçu, puis « Voir plus » ; l'onglet Activité montre tout, avec des
  filtres par type (échanges, rencontres, rendez-vous, notes, fiche, tâches et documents), par période et par projet.
  Les rendez-vous à venir sont à part.
- Chaque ligne : pictogramme, action, date du fait (et « noté le … » quand la saisie est plus tardive ; « vers le … »
  pour une date approximative), motif, lieu, projet et accès à la source.
- Sont des **échanges** : mails, messages directs (comptés par jour et par conversation, jamais lus ni marqués lus),
  appels et messages notés, présence à distance. Sont des **rencontres** : « Je l'ai croisé » et une présence sur
  place confirmée « croisé ». Un rendez-vous prévu, une invitation ou un numéro changé ne sont jamais ni l'un ni
  l'autre. Un même événement n'est raconté qu'une fois. Un fait dont la source a été archivée ou supprimée reste,
  sans lien.
- **« Je l'ai croisé »** : la personne est préremplie ; date et heure modifiables, « date approximative », lieu,
  rendez-vous, projet (un projet existant seulement), motif, note privée (reste dans SYLAS). SYLAS propose ce que
  l'agenda établit — le rendez-vous de la personne, son lieu, les autres invités à cocher (rien n'est coché
  d'office), un choix s'il y en a plusieurs — et compte les messages directs des deux derniers jours, sans rien
  marquer lu. Un créneau prévu ne prouve ni la durée ni la présence : l'écran le dit.
- « Retirer » sur une rencontre de la chronologie (la rencontre disparaît avec sa dernière personne).
- Une rencontre déjà notée au même moment (à six heures près) est proposée **à rejoindre** plutôt que dupliquée. Une
  rencontre est un compte rendu commun : une correction vaut pour toutes ses personnes.
- Rattachée à un rendez-vous, la rencontre confirme aussi la présence sur place de la personne à cette occurrence.
- Le tri « dernière rencontre » de l'annuaire compte aussi « Je l'ai croisé ».

## Technique

- Migration additive `202612212207_crm_rencontres.sql` : `crm_encounters`, `crm_encounter_people` (suivies par la
  fusion de fiches).
- `src/domains/crm/activity.ts` (`personActivity`, `filterActivity`) et `encounters.ts` (`recordEncounter`,
  `updateEncounter`, `removeFromEncounter`, `nearbyEncounters`, `recentEncounters`, `encounterDraft`).
- Actions `crm.encounter.record`, `.update`, `.remove` (interdites aux agents) ; événements `crm.encounter_recorded`,
  `crm.encounter_changed` (sans nom, lieu ni note) ; routes `/api/contacts/rencontres`, `/[id]`, `/[id]/retirer`.
- `src/components/crm/person-activity.tsx`, `encounter-dialog.tsx`, branchés dans `/contacts/[id]`.
- Tests : `contacts-activite.integration.ts` (5), `v7-contacts-activite.spec.ts` (3).

## Ce qui reste

- Interventions identifiées d'une personne dans un groupe (l'auteur d'un message de groupe n'est pas encore relié
  à une fiche) ; cadeaux, transactions autorisées, voyages et activités sportives communes.
- « Je l'ai croisé » depuis Aujourd'hui et un raccourci iPhone ; note vocale jointe volontairement.
- Sujet discuté, engagements et prochaine action préremplis (puis tâches après validation) : demanderait de lire le
  contenu des messages, donc une décision sur l'IA (budget, données de santé exclues).
- Corriger une rencontre depuis l'écran (l'action existe ; seul « Retirer » a son bouton).
