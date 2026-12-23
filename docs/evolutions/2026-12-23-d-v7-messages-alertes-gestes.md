# 2026-12-23 — D — Communication V7, étape 09E : alertes, gestes et état des plateformes (MSG9)

Fin de l'étape 09 du chantier [Communication V7](../communication/README.md), à la suite de 09D
([note C](2026-12-23-c-v7-competences-evolution.md)), sur la même branche.

## Ce qui change pour Alex

- **Règles d'alerte** (Réglages › Messages, ou Infos › Alertes dans une conversation) : alerter, alerter même pendant
  la tranquillité, ou silencieux, pour une conversation, un contact, un projet ou une plateforme. La plus précise gagne.
  « Que se passerait-il maintenant pour… » montre la règle gagnante, son motif et l'alerte.
- **Contenu** : par défaut, « De nouveaux messages sont arrivés ». Sur demande : nom, plateforme, projet, début du
  message, nombre de messages, priorité, action demandée. Une conversation privée n'alerte jamais.
- **Périodes de tranquillité** : par horaire et par jour, même après minuit, ou pendant un événement de l'agenda. Les
  messages arrivent, rien ne sonne, rien n'est annoncé après coup.
- **Répondre depuis une notification** : elle ouvre la bonne conversation. Là où le système montre un bouton
  « Répondre », il place le curseur dans l'éditeur. Rien ne part tout seul.
- **Archiver** une conversation, dans SYLAS seulement. Elle revient au prochain message reçu.
- **Gestes au doigt**, réglables ou coupés : glisser une conversation à gauche pour archiver, à droite pour lu ou non
  lu, avec Annuler ; glisser un message pour y répondre ; appui long ou double appui pour ses actions ; tirer pour
  actualiser. Chaque geste a son bouton. Un geste parti du bord reste au téléphone.
- **État des plateformes** : par compte, l'état, la dernière réussite, le retard, l'historique, ce qu'on peut lire et
  envoyer, la raison d'une panne et quoi faire. Actualiser, Réessayer et Vérifier (Slack).
- **Corrigé** : dans la vue « Non lus », une conversation ouverte se refermait dès qu'elle était lue.

## Technique

- Migration additive `202612231012_messages_alertes_gestes.sql` : trois tables et `message_threads.archived_at`.
- `alert-rules.ts` (décision et contenu, pur), `alerts.ts` (relève, envoi, réglages), `diagnostic.ts` (lecture seule).
  Actions `messages.alerts.*`, `messages.quiet.*`, `messages.gestures`, toutes interdites à une IA.
- Sans règle ni détail, l'alerte groupée d'avant est inchangée. Une conversation réglée a la sienne, remplacée par la
  suivante et close à la lecture. Un message vieux de plus de 30 minutes (réveil du Mac) ne donne qu'une alerte groupée.
- Tests : `messages-alertes.test.ts` (11), `messages-alertes.integration.ts` (10), `v7-messages-alertes.spec.ts` (5).
- Test adapté, plus précis : `lot-05` « plan 44 » vise la séance du lundi à midi ; selon l'agenda du moment, une autre
  séance tombait aussi à midi et la suite s'arrêtait.

## Limites

- iPhone : pas de bouton sur une notification web, toucher ouvre la conversation. Pas essayé sur un vrai iPhone.
- Pas de photo dans l'alerte (portraits non relevés) ; pas de réaction depuis SYLAS (la relève ne sait pas en envoyer).
- Le « résumé » est un nombre de messages : aucun message ne part chez une IA pour une alerte.
- Slack garde une alerte groupée, sans détail ; elle suit les règles de contact, de projet et de plateforme.
- SYLAS ne peut pas déclencher la relève du Mac.

## Ce qui reste

- Étape 10 : suivis, transformations, Aujourd'hui, C12, recette.
