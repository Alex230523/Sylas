# `src/domains/engagements` — promesses, changements, décisions

Ce que les Mails et les Messages annoncent (Communication V7, MSG9, étape 12C). SYLAS repère par des règles, Alex tranche.

| Fichier             | Rôle                                                                                                        | Base |
| ------------------- | ----------------------------------------------------------------------------------------------------------- | ---- |
| `detect.ts`         | Règles sur des phrases : promesse, « c'est fait », changement, décision, jour et sujet                      | non  |
| `points.ts`         | Étape 17A : demandes, changements suivis d'une valeur à l'autre, décisions et dates d'une suite de messages | non  |
| `sources.ts`        | Les textes relus : messages et mails des 45 derniers jours, avec leur interlocuteur                         | oui  |
| `commitments.ts`    | `listCommitments`, `saveCommitment`, `restoreCommitment`, `commitmentTask`                                  | oui  |
| `changes.ts`        | `listChanges` (rapproche d'un événement des 60 prochains jours), `answerChange` (agenda ou « Ignorer »)     | oui  |
| `decisions.ts`      | `threadDecisions` (un an, une conversation), `markDecision`                                                 | oui  |
| `meeting-detect.ts` | Un rendez-vous dans une phrase : un jour précis et une heure, et un titre sans la date                      | non  |
| `meetings.ts`       | `threadMeeting` (la proposition d'une conversation), `answerMeeting` (agenda ou « Ignorer »)                | oui  |

- **Tables** : `commitments` (texte chiffré, vide si ignorée), `commitment_sources` (empreinte de la phrase),
  `message_change_answers`, `message_decision_marks`, `message_meeting_answers`. Seules les réponses d'Alex s'enregistrent ; le reste est relu.
- **Émis** : `engagements.changed` (quoi, quel état ; jamais le texte ni la personne). **Écoutés** : aucun.
- **Écrans** : `/engagements`, Messages › Infos › Décisions, « Décidé » dans le résumé des messages ; `points.ts` sert aux cartes du résumé et à « Rattraper ».

## Règles

- Jamais lus : conversation privée ou exclue, module coupé, indésirables, corbeille, envois en nombre ; un mail reçu ne compte
  que d'une personne du carnet. Une promesse confirmée dont toutes les sources deviennent privées se tait aussi.
- Une même promesse : même auteur, même interlocuteur, sujet commun, moins de trois semaines d'écart. Une seule tâche.
- « Voilà » ou « c'est fait » est une preuve possible, jamais une clôture. Un jour ambigu reste en toutes lettres.
- Une question, un sondage, un « ok » ou un emoji ne confirme aucune décision.
- L'agenda : version revérifiée sous verrou, invités et série signalés et cochés, durée gardée. Une annulation dans une série
  ne retire que sa date ; les horaires d'une série se changent dans Apple Calendar.
- Toutes les actions sont fermées aux agents.
