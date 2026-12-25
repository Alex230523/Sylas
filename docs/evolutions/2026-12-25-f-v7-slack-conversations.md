# 2026-12-25 — F — Communication V7, étape 16A : les conversations privées de Slack

MSG5 et MSG7 ([recette V7](../communication/RECETTE.md)).

## Ce qui change pour Alex

- Un message privé Slack s'ouvre dans **Messages** comme une conversation : tout l'échange, recherche, citations, projets,
  enregistrement. Après une réponse dans Slack, elle reste dans la liste.
- **« 2 réponses »** sous un message ouvre son fil ; on revient à la conversation d'un clic.
- Les fichiers partagés dans Slack sont nommés, à ouvrir dans Slack.
- Dans Aujourd'hui, un message privé Slack en attente mène à sa conversation.

## Choix

- Une ligne par conversation : contact, projet et échéance valent pour l'échange en attente comme pour la conversation. Une mention
  dans un canal garde sa propre ligne.
- Slack ne dit pas ce qui est lu. Une réponse d'Alex vaut lecture de ce qui la précède ; à la mise à jour, ce qui date de plus de
  quatorze jours est lu.
- Lecture seule, aucun nouveau droit : cinq fils relus au plus par passage, et seulement s'ils ont une réponse nouvelle.

## Corrigé au passage

- Le résumé montrait deux cartes pour un même message privé Slack.
- Une conversation Slack privée ou exclue apparaissait encore dans « À traiter » avec son texte.
- Slackbot s'affichait sous son identifiant.

## Technique

- Migration `202612251451_slack_conversations.sql` : deux colonnes, deux index, repère de lecture des conversations Slack avancé.
- Tests : `slack-conversations.integration.ts`, `v7-slack.spec.ts` ; la fausse API sait répondre dans un fil et dater une page.

## Ce qui reste

- Les canaux : droits `channels:read` et `groups:read` à accorder par Alex. Une réponse dans un fil est non lue, mais ne passe pas
  dans « À répondre ». Un fil ancien qui reprend n'est vu que si son message d'origine est parmi les vingt derniers.
