# `src/domains/assistant` — module Assistant SYLAS (lot 2)

Le chat avec SYLAS (`/assistant` et « Dis Siri, SYLAS »), ses outils, les propositions d'action qu'Alex valide, et les textes que SYLAS rédige (briefing du matin, revue du dimanche ; stockage commun avec le digest et le point hebdo). Cahier des charges : [docs/cahier-des-charges/assistant.md](../../../docs/cahier-des-charges/assistant.md). Décisions : [ADR 0019](../../../docs/decisions/0019-assistant.md), [ADR 0022](../../../docs/decisions/0022-voix-gratuites.md).

L'appel à Claude passe toujours par la passerelle `src/ai/gateway.ts` ([ADR 0017](../../../docs/decisions/0017-ia-claude.md)). Les consignes et la définition des outils sont dans `src/ai/prompts/assistant.ts` et `briefings.ts`.

## Fichiers

| Fichier        | Rôle                                                                                                                                                                                                    |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `chat.ts`      | Conversations : créer, lister, archiver ; `sendMessage` (boucle d'outils, 8 étapes au plus, 40 messages d'historique) ; `askFromSiri` (même conversation dans les 10 minutes)                           |
| `tools.ts`     | Exécution des outils : lecture par les fonctions publiques des modules ; résultat externe encadré et contaminant ; outils de proposition                                                                |
| `proposals.ts` | Propositions : types (tâche, événement, fermeture dans une app, créneau, note, lieu visité, idée de bucket list…), paramètres vérifiés, phrase écrite par SYLAS, valider / refuser / expirer (14 jours) |
| `remarks.ts`   | « SYLAS a remarqué » : remarques écartées pour la journée (son code seulement, jamais son texte)                                                                                                        |
| `briefings.ts` | Textes de SYLAS : faits rassemblés par SYLAS (module par module), rédaction par Claude sans outil, un texte par période, notification                                                                   |
| `drop.ts`      | Zone « Déposer » : un texte en vrac trié par Claude (sans outil), chaque élément devient une proposition (`proposalFor`, pur)                                                                           |
| `weather.ts`   | Météo Open-Meteo (coordonnées arrondies, 3 s au plus, cache de 30 minutes ; une panne donne `null`)                                                                                                     |

## Tables (migration 0010)

| Table                     | Contenu                                                                                                                          |
| ------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `assistant_conversations` | Titre (première question), canal (web ou Siri), contamination (`tainted_at`), archivage                                          |
| `assistant_messages`      | Messages tels qu'échangés avec l'API (blocs, réflexion comprise), texte affiché, outils appelés                                  |
| `ai_proposals`            | Type, paramètres vérifiés, phrase, source (assistant, Siri, automatisation), conversation, état, erreur, élément créé ou touché  |
| `briefings`               | Type (`morning`, `weekly_review`, `newsletter_digest`, `hub_weekly`), période, texte, faits utilisés (sans contenu externe brut) |

`ai_settings` et `ai_calls`, de la même migration, appartiennent à `src/ai` (passerelle).

## Outils de l'assistant

| Outil                                                                            | Lit                                                                                                                                   | Contamine la conversation                                                              |
| -------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| `chercher`                                                                       | Recherche ⌘K                                                                                                                          | Si un mail, une demande, un colis ou une tâche d'app ressort                           |
| `lister_taches`, `agenda`, `meteo`                                               | Tâches, agenda, météo                                                                                                                 | Non                                                                                    |
| `mails_a_traiter`, `lire_mail`, `colis`, `mega_hub`, `dernier_texte`             | Mails, colis, méga hub, textes de SYLAS                                                                                               | Oui                                                                                    |
| `documents`                                                                      | Ce que Claude a lu des documents déposés (résumé, faits, lien du fichier)                                                             | Oui                                                                                    |
| `voyages` (atlas, lot 7)                                                         | Chiffres de l'atlas calculés par SYLAS : pays, jours et nuits dans un pays, une année, un lieu, les souhaits ; dit ce qui est inconnu | Seulement s'il rend des noms de lieux ou de voyages (détail d'un pays, lieu, souhaits) |
| `proposer_tache`, `proposer_evenement`, `proposer_fermeture`, `proposer_creneau` | — (créent une proposition)                                                                                                            | Refusés si la conversation est contaminée                                              |
| `actions_disponibles`, `decrire_action`, `agir` (lot 17)                         | Le catalogue des actions ; `agir` fait (« seul ») ou propose (« sur validation »), par `src/actions/assistant.ts`                     | `agir` refusé si la conversation est contaminée                                        |

## Événements

- **Émis** : `ai.proposal_created`, `ai.proposal_decided`, `assistant.briefing_created`, `assistant.remark_dismissed` (le code de la remarque) ; une proposition validée émet ceux de son action (`item.created`, `task.*`, `calendar.change_queued`, `hub.task_close_requested`…).
- **Écoutés** : aucun. Le briefing, la revue, le digest et le point hebdo sont lancés par les règles programmées du centre d'automatisations.

## Règles

- Claude ne fait une action seul que si la matrice d'autonomie le permet (ADR 0050, lot 17), par la couche d'actions, en tant qu'agent `assistant` ; sinon il **propose**, et « Valider » exécute. L'arrêt général (Réglages › Agents) coupe tous ses outils.
- Un contenu externe est toujours encadré (`untrusted("donnees_externes", …)`) et marque la conversation.
- Les textes de SYLAS n'ont aucun outil : SYLAS rassemble les faits, Claude rédige.
- Un module coupé n'apparaît ni dans les outils ni dans les textes.
