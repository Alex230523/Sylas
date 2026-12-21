# 2026-12-21 — I — Communication V7, étape 05C : Messages, menu, conversation ouverte et lecture

Troisième partie de l'étape 05 du chantier [Communication V7](../communication/README.md) : MSG5 (menu et
classement), MSG7 (conversation ouverte), MSG8 (lecture synchronisée). Le résumé « Derniers messages reçus »
(MSG6) suit en 05D.

## Ce qui change pour Alex

- **Menu de Messages** à gauche, que « Masquer le menu » cache et rouvre (le choix est mémorisé) : Conversations,
  Non lus, À répondre, Mentions, Groupes, Favoris ; les épinglées ; les plateformes avec leurs non-lus ; les projets
  existants ; les 22 catégories des Mails ; Sans classement.
- **Favori et épinglage** sont distincts ; une épinglée passe en tête de la liste et dans le menu.
- **Catégories** d'une conversation entière, depuis « Infos » (jamais d'un message seul).
- **La conversation s'ouvre en bulles** : reçues à gauche, envoyées à droite, rangées par jour, « Nouveaux
  messages » avant le premier non lu, liens cliquables, pièces jointes décrites, texte coupé signalé. Les messages
  plus anciens se chargent sans saut ; si tu relis plus haut, un bouton dit combien de nouveaux messages sont
  arrivés. Une recherche dans la conversation (Précédent / Suivant) ramène à la position d'origine quand on la ferme.
- Les **autres conversations directes** de la même personne (une par application) se rejoignent en un clic.
- **Lu pour de vrai** : une conversation devient lue quand tu l'as ouverte et que son dernier message est affiché ;
  jamais parce que la liste l'a présélectionnée, ni par la relève. « Non lu » reste dans SYLAS. Quand tout est lu,
  SYLAS demande à Beeper de le marquer lu aussi — **dès que l'agent du Mac sera mis à jour** (voir plus bas).
- Depuis la fiche d'un contact, la bande des conversations ouvre maintenant la bonne conversation.

## Technique

- Migration `202612211845_messages_lecture_classement.sql` (additive) : curseur de lecture, favori, épinglage sur
  `message_threads` (tout l'existant compte comme lu) ; `message_thread_categories` ; `message_read_marks`.
- `src/domains/messages/reading.ts` (lecture, demandes vers Beeper, favori, épinglage, catégories), `threads.ts`
  (non-lus, rattrapage sans non-lus, `chats[].unread` facultatif dans le contrat 2), `inbox.ts` (vues du menu).
- Actions `messages.thread.read`, `messages.thread.flag`, `messages.thread.categories` (interdites aux agents) ;
  `messages.read_marks.list` et `.report` pour le jeton « Messages » ; routes `/api/messages/fils/lecture`,
  `/classement`, `/categories`, `/api/messages/fils/[id]/messages` (lecture d'une page), `/api/capture/messages/lectures`.
- Tests : `messages-lecture.integration.ts` (9), `messages-menu.test.ts` (3), `v7-messages.spec.ts` (5).

## Ce qui reste

- **Côté Mac (à faire avec Alex)** : l'agent de relève doit lire les demandes de lecture
  (`GET /api/capture/messages/lectures`), appeler Beeper (`/v1/chats/{id}/read`, à vérifier sur la version du Mac),
  rendre compte (`POST`), et envoyer les non-lus de chaque conversation (`chats[].unread`). Cela passe par une nouvelle
  version de `releve.py` et `agent.py update` ; rien n'a été changé sur le Mac.
- Slack : lecture locale seulement (SYLAS n'a pas le droit d'écrire dans Slack).
- MSG5 : sélecteur de compte, projets secondaires et suggestion « Associer cette conversation à… », tri et
  regroupement, clic droit sur un fil, archivage et suppression « pour moi / pour tous », Messages enregistrés, En
  attente de réponse, « Communication » dans la fiche projet.
- MSG7 : portraits des participants, filtres de groupe, réactions, citations liées, sous-fils Slack, vocaux, menu des
  bulles ; fenêtre Infos à 560 px (520 aujourd'hui).
- Non vérifié : un vrai compte Beeper (les demandes de lecture n'ont été lues que par le test).
