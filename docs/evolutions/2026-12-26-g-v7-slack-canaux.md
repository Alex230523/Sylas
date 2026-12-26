# 2026-12-26 — G — Communication V7, étape 18A : les canaux Slack

MSG2, MSG3 et MSG8 ([recette V7](../communication/RECETTE.md)).

## Ce qui change pour Alex

- Les canaux Slack dont il est membre, publics et privés, s'ouvrent dans Messages comme les autres conversations, avec leurs fils de réponses. Un nouveau canal arrive tout seul ; SYLAS n'en rejoint aucun.
- Une mention garde sa ligne dans « À répondre » et gagne « Voir dans #canal », qui ouvre le canal à ce message.
- Un canal n'attend jamais de réponse et ne sonne pas : seules les mentions le font, comme avant.
- Réglages › Messages › Conversations relevées : exclure un canal, le passer en privé. Exclu, Slack n'est plus interrogé dessus.
- « @quelqu'un » devient le vrai nom, aussi dans les conversations privées.

Il faut ajouter `channels:read` et `groups:read` à l'application Slack ([runbook](../runbooks/brancher-slack.md)). Sans elles, rien ne change, et Réglages › Messages › Slack dit ce qui manque.

## Choix

- Dix canaux par passage de dix minutes, chacun son tour : avec trente canaux, un message arrive en trente minutes au plus. Les messages privés et les mentions gardent dix minutes.
- Les canaux passent en dernier. Slack saturé ou une autorisation retirée ne coupe qu'eux.
- Au premier relevé, l'historique est déjà lu. Ensuite un message est non lu jusqu'à ce qu'Alex le lise, ici ou dans Slack, si Slack le dit.
- « Promesses et changements » lit les canaux en dernier : un canal bavard ne prend pas la place des conversations.

## Limites

- Jamais essayé sur le vrai espace Slack. La documentation de Slack ne garantit pas le « dernier message lu » pour un canal ; s'il manque, un canal lu seulement dans Slack reste non lu ici.
- Un message supprimé dans Slack reste dans SYLAS. Une modification est reprise parmi les cent derniers messages.
- Après une absence, mille messages au plus sont rattrapés par canal ; au-delà, un trou reste.
- Lecture seule : répondre se fait dans Slack.

## Technique

- Migration additive `202612261907_slack_canaux.sql` : `message_threads.source_read_key`, `slack_waiting.entry_id`.
- `keepSlackChannels` (`src/connectors/slack.ts`), `memberChannels`, `lastRead`, `loadNames` (`slack/api.ts`), `linkSlackMentions` (`src/domains/messages/slack-threads.ts`), `channelTurn` (`slack.ts`).
