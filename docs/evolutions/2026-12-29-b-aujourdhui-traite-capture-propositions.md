# 2026-12-29 — B — Aujourd'hui : « Traité » sur un message, capture sans rappel, propositions au clic

Trois retouches demandées par Alex le 29/12.

## Ce qui change

- **« Traité » sur une conversation d'« À traiter »** : une conversation qui se finit, sans rien à répondre, quitte la liste au clic. Elle y revient au prochain message reçu. Rien n'est marqué lu, l'échéance de réponse n'est pas touchée.
  - Migration `202612291540_messages_fil_traite` : colonne `message_threads.handled_at`.
  - `markThreadHandled` (`src/domains/messages/reading.ts`), action `messages.thread.handled` (un agent peut la faire seul, comme « Ignorer » de Slack), route `POST /api/messages/fils/traite`, `ThreadSummary.handled`, filtre dans `threadsNeedingReply`.
- **Capture d'une tâche** : plus de rappel de la syntaxe sous le champ vide (`QuickAdd help={false}` dans la barre de capture). L'aperçu de ce qui est compris reste, dès qu'on tape. La page Tâches garde le rappel.
- **Valider ou refuser une proposition** : le choix s'affiche au clic (`ProposalCard`), le serveur confirme derrière ; un échec remet la proposition en attente avec son message. La page est toujours relue après l'écriture, parce qu'une proposition validée peut changer d'autres cartes.

## Tests

- Intégration `a-traiter` : traitée, puis de retour au message suivant ; conversation inconnue refusée.
- Bout en bout : `v7-transformer` (« Traité : Lou Transforme »), `lot-14b` (champ vide sans rappel), `cases-immediates` (proposition refusée au clic, refus du serveur), `lot-02` (lecture de la base attendue).

## Limites

- « Traité » ne vaut que pour les conversations de Beeper ; Slack garde « Ignorer ».
- Une conversation traitée qui porte une échéance de réponse ne revient pas à l'échéance, seulement au prochain message.
