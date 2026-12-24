# 2026-12-24 — G — Communication V7, étape 12C : promesses, changements de programme, décisions

Troisième partie du reste de MSG9 ([recette V7](../communication/RECETTE.md)).

## Ce qui change pour Alex

- Nouvelle page **Promesses et changements** (menus de Messages et de Mails, ⌘K).
- **Ce que j'ai promis** et **Ce qu'on m'a promis** : la phrase, la personne, l'échéance, le message d'origine. Confirmer,
  Corriger, En faire une tâche, C'est fait, Ignorer (avec « Annuler »). La même promesse par mail et par WhatsApp n'apparaît
  qu'une fois et ne donne qu'une tâche. « Voilà le devis » est montré comme preuve possible, sans rien fermer.
- **Changements de programme** : « la réunion est déplacée à 11 h dans la salle Omega » est rapproché de l'agenda, avec
  l'ancienne et la nouvelle valeur. L'agenda ne change qu'après validation. Plusieurs événements possibles : SYLAS demande lequel.
  Un changement retiré ensuite (« on garde la salle ») disparaît.
- **Infos → Décisions** dans une conversation : proposées, confirmées, remplacées, annulées, contradictions, et correction.
  Le résumé des messages affiche la décision du moment.

## Choix

- Des règles, pas d'IA : gratuit, local, et chaque repérage se comprend. En échange, une tournure inhabituelle passe à côté.
- Ce qui est repéré n'est pas enregistré, seules les réponses le sont.

## Technique

- `src/domains/engagements/` (voir son README), actions `engagements.*`, routes `/api/engagements` et
  `/api/messages/fils/<id>/decisions`, `eventVersion` dans l'agenda. Migration additive `202612241652_messages_engagements.sql`.
- Tests : `engagements-detect.test.ts` (11), `engagements.integration.ts` (7), `v7-engagements.spec.ts` (5).

## Ce qui reste

- Règles jamais éprouvées sur de vraies conversations : seuils et tournures à ajuster après les premiers jours.
- Français surtout ; quelques formes simples en anglais et en néerlandais.
- Changements et décisions lus dans les Messages seulement, pas dans les Mails. Slack : selon ce que la relève garde.
- Transcription des vocaux, traduction.
