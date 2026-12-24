# Assistant SYLAS

| Lot                | Difficulté | Urgence | État                       | Identifiant |
| ------------------ | ---------- | ------- | -------------------------- | ----------- |
| 2, puis chaque lot | 4/5        | 4/5     | Livré, en recette (lot 02) | `assistant` |

SYLAS incarné : l'orbe qui respire, écoute et répond à voix haute.

## Fonctionnalités

- Orbe et voix : Alex parle, SYLAS répond à voix haute. — **Livré** avec les voix gratuites ([ADR 0022](../decisions/0022-voix-gratuites.md)) : dictée et lecture du navigateur sur le Mac, l'orbe suit l'échange (écoute, réflexion, parole).
- Chat dans l'application ; Claude utilise les fonctions de SYLAS comme outils. — **Livré** (`/assistant`, outils de lecture et de proposition, [ADR 0019](../decisions/0019-assistant.md)).
- Briefing du matin, revue du dimanche. — **Livré**, plus le digest des newsletters et le point hebdo du méga hub (`/assistant/textes`).
- Questions sur la vie d'Alex (« qu'ai-je promis à qui cette semaine ? »). — **Livré** sur les tâches, l'agenda, les mails, les colis, le méga hub, la météo et les voyages (outil « voyages », 24/12/2026 : « Combien de jours en Turquie ? ») ; les autres modules s'ajoutent avec leurs lots.
- Actions en langage naturel. — **Livré** : propositions (tâche, événement, fermeture dans une app, créneau) ; depuis le lot 17, le reste du catalogue des actions selon la matrice d'autonomie (seul, sur validation, interdit), avec l'arrêt général de Réglages › Agents.
- Zone « Déposer » (demande du 17/12/2026). — **Livré** (`/deposer`) : un texte en vrac que Claude découpe en propositions (tâche, rendez-vous, note, pays visité, idée de bucket list) ; un document déposé et lu ([ADR 0052](../decisions/0052-documents-lus-par-claude.md)), dont l'assistant se sert ensuite pour répondre, lien du fichier compris.
- « Dis Siri, SYLAS » (Raccourci). — **Livré** ([runbook](../runbooks/siri-assistant.md)) ; le micro Home Assistant avec le mot « SYLAS » viendra au lot 9.

## Données et connecteurs

Claude (Haiku pour le tri, Sonnet pour les brouillons, les textes et l'assistant, Opus réservé aux gros travaux ponctuels), voix du navigateur et de Siri, Open-Meteo (météo, gratuit), tous les modules.

## Automatisations

| Automatisation    | Déclencheur → résultat                                                                                                                 | Lot | État                                                                                                                |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------------------- | --- | ------------------------------------------------------------------------------------------------------------------- |
| Briefing du matin | 6 h 30 → notification et cockpit                                                                                                       | 2   | Livré (agenda, priorités, mails, colis, méga hub, météo)                                                            |
| Revue du dimanche | Dimanche 18 h → bilan : fait et en retard, mails en attente, dépenses de la semaine, charge d'entraînement, échéances business à venir | 2   | Livré (fait, en retard, mails en attente, semaine suivante, échéances, méga hub) ; dépenses : lot 4 ; sport : lot 5 |

## Liens avec les autres modules

Tous les modules : l'assistant les lit par leurs fonctions publiques ; ses propositions créent des tâches, des événements, des créneaux ou des fermetures dans les applications.

## Notes

Chaque appel à Claude et chaque proposition sont tracés (sans contenu). Une conversation qui a lu un contenu externe (mail, demande d'un utilisateur) ne peut plus rien proposer. Le jeu de test du tri (`src/ai/eval`) valide tout changement de prompt ou de modèle du tri.

## Points ouverts

- Accès depuis Claude Desktop / Claude Code par un serveur MCP local à travers Tailscale : reporté (voir [LOT-02](../lots/LOT-02.md)).

## Contrat du module

Détail technique : [src/domains/assistant/README.md](../../src/domains/assistant/README.md) et [src/ai/README.md](../../src/ai/README.md).

- **Tables** (migration 0010) : `ai_settings`, `ai_calls`, `assistant_conversations`, `assistant_messages`, `ai_proposals`, `briefings`.
- **Événements émis** : `ai.proposal_created`, `ai.proposal_decided`, `assistant.briefing_created`, `assistant.remark_dismissed`, `drop.sorted`, et ceux des actions validées (`item.created`, `task.*`, `calendar.change_queued`, `hub.task_close_requested`…).
- **Événements écoutés** : aucun directement (les textes programmés sont des règles du centre d'automatisations).
- **Écrans** : `/assistant` (chat, propositions, conversations), `/assistant/textes`, `/deposer`, Réglages › IA, Réglages › Raccourcis (« Dis Siri, SYLAS »), widgets « Briefing du matin » et « À valider » du cockpit.
- **Routes** : `/api/deposer`, `/api/assistant/conversations`, `/[id]`, `/[id]/messages` ; `/api/assistant/proposals/[id]` ; `/api/assistant/siri` (jeton de portée « assistant ») ; `/api/ai/key`, `/api/ai/settings`.
- **Tests** : `tests/unit/assistant-hub.test.ts`, `tests/unit/ai.test.ts`, `tests/integration/ai.integration.ts` (passerelle, plafond), `tests/integration/assistant.integration.ts`, `tests/integration/briefings.integration.ts`, `tests/integration/drop.integration.ts`, `tests/unit/deposer.test.ts`, parcours E2E « réglages › IA », « assistant », « Dis Siri, SYLAS », « cockpit ».
- **Recette** : [VERIFICATION-02.md](../recette/VERIFICATION-02.md).
