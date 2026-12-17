# `src/domains/agents` — agents externes (lot 17)

Claude Desktop et Claude Code (plus tard ChatGPT ou Dot) travaillent avec SYLAS **comme agents** : chacun est une identité, avec ce qu'Alex lui ouvre. Décisions : [ADR 0047](../../../docs/decisions/0047-passerelle-des-agents.md), [ADR 0050](../../../docs/decisions/0050-matrice-d-autonomie.md). Lot : [LOT-17](../../../docs/lots/LOT-17.md).

## Fichiers

| Fichier     | Rôle                                                                                                                                                                                         |
| ----------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `agents.ts` | Agents : créer (jeton `sylas_agt_…` montré une fois, empreinte SHA-256 en base), modifier, révoquer, règles par action, arrêt général, authentification par jeton, débit, journal (90 jours) |

Le reste vit ailleurs, exprès :

- `src/lib/agents.ts` : modules jamais ouverts, politique effective, `loadAgentGrant` (relu par `runAction` à chaque action).
- `src/actions/agents.ts` : les gestes d'Alex, comme actions (interdites aux IA, connexion récente).
- `src/actions/gateway.ts` : ce qu'un agent lit et fait, son catalogue.
- `src/server/agents.ts` : la porte HTTP (`Authorization: Bearer`), et les routes `src/app/api/agents/`.

## Tables (migration 0046)

| Table            | Contenu                                                                                                                           |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `agents`         | Nom, application, empreinte et quatre derniers caractères du jeton, modules (jamais santé, journal, finances), débit, date de fin |
| `agent_policies` | Écart d'un agent à la politique d'une action : `autonomous`, `validation` ou `forbidden`                                          |
| `agent_calls`    | Journal : lecture ou action, nom, issue (`ok`, `proposed`, `denied`, `limited`, `error`) ; jamais les paramètres                  |

La même migration ajoute l'arrêt général (`ai_settings.agents_paused_at`) et la source `agent` aux propositions.

## Événements

- **Émis** : `agent.created` (application, nombre de modules), `agent.updated`, `agent.revoked`, `agent.policy_changed` (la règle choisie), `agents.paused`. L'audit note `agents.created`, `agents.updated`, `agents.revoked`, `agents.policy_set`, `agents.paused`, `agents.resumed`, et chaque refus (`action.denied`, avec l'agent).
- **Écoutés** : aucun.
