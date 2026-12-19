# 2026-12-19 — J — Intégration du module Messages (travaux de Codex)

Le module Messages préparé avec Codex/ChatGPT entre dans le dépôt : Slack, relève Beeper depuis le Mac
(WhatsApp personnel, Messenger, Instagram, LinkedIn), messages partagés à la main, liens avec les contacts et
les casquettes, échéances de réponse, corrections des branchements Outlook et Gmail. Il tournait déjà en
production sur le Mac (copie de travail non commitée sur `5523511`, migrations appliquées le 18/12).

## Ce qui a changé par rapport à la fusion préparée par Codex

- **Migrations** : les trois migrations Messages gardent leur nom de production (`0059_liens_messages`,
  `0060_messages_partages`, `0061_passerelle_messages`) au lieu d'être renommées 0061 à 0063 avec une
  réécriture de `schema_migrations`. Les nouvelles migrations sont horodatées, et la CI compare chaque PR à
  `main` ([ADR 0054](../decisions/0054-noms-de-migrations-horodates.md)).
- **Module à part** : actions dans `src/actions/messages.ts` (module `messages`), interrupteur propre ; coupé,
  la page le dit, la relève est refusée, Aujourd'hui n'affiche plus Slack.
- **Compteur et alertes** : le compteur ne compte que ce qui attend une réponse ; une seule alerte non lue pour
  les messages reçus du Mac.
- **Relève du Mac** : l'agent Python est l'unique implémentation (l'agent Swift sort du dépôt). Version 2.0 :
  copie installée de `releve.py`, empreintes relues dans `TRUSTED` contrôlées par la CI, `agent.py update` qui
  garde Trousseau et progression, bilan envoyé à SYLAS après chaque passage.
- **Indicateur dans SYLAS** à la place de l'extension Chrome.
- **Branchement des mails** : le journal du serveur retient la classe, le statut et le code OAuth d'un échec,
  jamais son message.
- **Plusieurs agents** : règles communes dans [AGENTS.md](../../AGENTS.md), modèle de pull request, `.gitignore`
  et `.dockerignore` (données de déploiement, sauvegardes, `.dump`).

## À faire sur le Mac (après validation d'Alex)

Déploiement, `agent.py update`, vérification de l'indicateur, révocation de l'ancien jeton Messages : voir le
rapport d'intégration et [mac/messages/automatique/README.md](../../mac/messages/automatique/README.md).
