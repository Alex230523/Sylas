# 2026-12-26 — F — Communication V7, étape 17D : traduire dans Messages

MSG9 ([recette V7](../communication/RECETTE.md)). Décision : [ADR 0067](../decisions/0067-traduction-locale-des-messages.md).

## Ce qui change pour Alex

- « ⋯ » sur un message, puis **Traduire** : le français à la place du néerlandais, de l'anglais ou de l'allemand, avec sa langue et « Voir l'original ».
- **Traduire ce fil** : les messages étrangers d'une conversation s'ouvrent en français. Le choix est gardé pour cette conversation.
- Un chiffre, un lien ou un nom de l'original absent de la traduction est écrit dessous : « À vérifier dans l'original ».
- Dans la réponse, **Traduire** montre sa version, la version traduite et ce que celle-ci redonne en français. Un bouton la met dans le champ, un autre revient au texte d'origine. Rien n'est envoyé.
- Réglages › Messages › Traduction : « Essayer le traducteur ».

À installer une fois : [traduction-des-messages.md](../runbooks/traduction-des-messages.md). Sans cela, rien ne change.

## Limites

- Le sens est bon, pas toujours exact, surtout en flamand parlé : pour une date, un montant ou une décision, regarder l'original.
- Une langue non reconnue (message très court) n'est traduite que si Alex la choisit.
- « Rattraper », les filtres, le fil de réponses Slack et les vocaux transcrits restent dans leur langue.

## Technique

- Migration additive `202612261724_messages_traduction.sql` : `message_threads.translate_at`.
- `deploy/traduction/` (serveur, moteur, modèles), `src/connectors/translation/bergamot.ts`, `src/domains/messages/language.ts`, `translate-text.ts`, `translations.ts`, routes `/api/messages/traduction`, `/reponse`, `/essai` ; le choix passe par l'action `messages.thread.flag`.
- `SYLAS_TRANSCRIPTION_URL` et `SYLAS_TRANSLATION_URL` partagent la même vérification d'adresse locale.
- CI : nouveau contrôle « Traduction locale des messages », avec le vrai moteur et les vrais modèles.
