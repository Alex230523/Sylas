# Lot 17 — Agents, MCP local, matrice d'autonomie, essai de Dot

- **Branche** : `lot-17-agents` (première partie), `lot-17-mcp` (deuxième)
- **Livré le** : 17 décembre 2026, pour recette
- **Décisions** : [ADR 0047](../decisions/0047-passerelle-des-agents.md) (passerelle des agents, MCP local d'abord) et [ADR 0050](../decisions/0050-matrice-d-autonomie.md) (matrice d'autonomie appliquée par le serveur), sur la couche d'actions de l'[ADR 0045](../decisions/0045-couche-d-actions.md)
- **Pourquoi** : Alex veut que Claude Desktop et Claude Code, sur son Mac, travaillent avec SYLAS. Ils ne doivent rien pouvoir faire que la matrice n'autorise, ni exposer le cockpit à Internet.

## Ce qui change pour Alex

**Réglages › Agents** :

- **Créer un agent** : un nom, l'application (Claude Desktop, Claude Code…), les modules qu'Alex lui ouvre, un débit (par minute, par jour) et une durée de validité. SYLAS montre son jeton **une seule fois**. Santé, journal et finances ne sont jamais proposés.
- **Pour chaque agent** :
  - ses modules et son débit, modifiables, et sa durée, qu'on peut prolonger ;
  - ses **règles par action** : la règle de SYLAS par défaut, ou « Seul », « Sur validation », « Interdit » ;
  - son **journal** (quoi, quand, l'issue ; jamais les paramètres) ;
  - **Révoquer**.
- **Arrêt général** : un bouton arrête tous les agents, l'assistant de SYLAS compris, jusqu'à la reprise.

Ce qu'un agent demande « sur validation » arrive dans **« À valider »**, sous la forme « L'agent « … » demande : … », avec les paramètres cités. Valider exécute cette action-là, avec ces paramètres-là.

## Périmètre livré (première partie)

| Fonction                                                                                                                        | Où                                                                                                               |
| ------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| Un agent = une identité : jeton `sylas_agt_…` (empreinte seule en base), modules, débit, date de fin, révocation                | `db/migrations/0046_agents.sql` (table `agents`), `src/domains/agents/agents.ts`                                 |
| Santé, journal et finances jamais ouverts, vérifié par le code **et** par une contrainte de la base                             | `CLOSED_MODULES` (`src/lib/agents.ts`), contrainte de `agents.modules`                                           |
| Matrice d'autonomie appliquée par le serveur : la politique de chaque action, plus les écarts d'Alex agent par agent            | `authorize` (`src/actions/action.ts`), `loadAgentGrant` relu par `runAction`, table `agent_policies`             |
| « Sur validation » : une proposition `agent_action`, exécutée seulement quand Alex la valide, avec la matrice relue à ce moment | `src/domains/assistant/proposals.ts`, `src/actions/gateway.ts`                                                   |
| Arrêt général                                                                                                                   | colonne `ai_settings.agents_paused_at`                                                                           |
| Débit par minute et par jour, journal de 90 jours                                                                               | table `agent_calls`                                                                                              |
| API des agents, par jeton                                                                                                       | `GET /api/agents/v1`, `POST /api/agents/v1/lire/:outil`, `POST /api/agents/v1/actions/:nom`                      |
| Actions d'Alex : `agents.create`, `agents.update`, `agents.revoke`, `agents.policy.set`, `agents.pause`                         | `src/actions/agents.ts` ; routes `/api/agents`, `/api/agents/:id`, `/api/agents/:id/regles`, `/api/agents/arret` |
| Réglages › Agents                                                                                                               | `src/app/(owner)/reglages/agents/page.tsx`, `src/components/agents/`                                             |

## Règles

- **Le serveur décide, jamais les consignes du modèle.** Une IA n'agit que par une action du catalogue. `runAction` relit l'agent en base à chaque demande : arrêt général, révocation, date de fin, modules, écarts. La passerelle n'est jamais la seule barrière.
- **Une action interdite aux agents le reste.** C'est le cas de la santé, des proches, des agents eux-mêmes et de ce qui corrige la vérité d'Alex. Aucun écart ne l'ouvre : la passerelle et l'action `agents.policy.set` le refusent toutes les deux.
- **Une validation porte sur une action et ses paramètres précis.** Si l'agent est révoqué, si le module est fermé ou si l'action devient interdite avant le clic, la proposition échoue (« échouée ») sans rien exécuter.
- **Un refus ne dit rien du schéma** : `runAction` autorise désormais **avant** de valider l'entrée.
- **Ce qu'un agent lit** :
  - la recherche, réduite à ses modules (jamais la santé) ;
  - les tâches, l'agenda, la météo ;
  - les mails et les colis, si « Mails » est ouvert (encadrés comme données externes) ;
  - le méga hub ;
  - les documents lus, si « Documents » est ouvert.

  Le briefing et la revue ne lui sont pas ouverts : ils mêlent tous les modules.

- **Ce qu'un agent reçoit d'une action** : l'identifiant de ce qui a été créé ou touché, rien de plus.
- **Le journal de l'agent** garde le nom et l'issue de chaque appel, jamais ses paramètres ni sa réponse. L'audit garde les refus (`action.denied`, avec l'agent) et chaque geste d'Alex sur les agents.
- **SYLAS reste fermé à Internet** : l'API des agents est sur le même serveur, joignable par Tailscale seulement. Le jeton passe dans l'en-tête `Authorization`, jamais dans un cookie, et les jetons faux sont freinés par adresse.

## Tests

- **Unitaires** : `tests/unit/agents.test.ts`. Il couvre :
  - la politique effective ;
  - l'autorisation d'un agent (inactif, module fermé, validation) ;
  - le catalogue d'un agent ;
  - les paramètres cités ;
  - l'identifiant seul ;
  - le PATCH qui garde les modules ;
  - les actions `agents.*`, interdites aux IA.
- **Intégration** : `tests/integration/agents.integration.ts`. Il couvre :
  - l'empreinte seule du jeton ;
  - la révocation et l'expiration ;
  - la contrainte de la base ;
  - aucune IA ne crée d'agent ;
  - le catalogue ;
  - « seul » au nom de l'IA ;
  - « sur validation », puis validé ;
  - une validation après révocation, qui échoue ;
  - les refus à l'audit ;
  - les lectures ;
  - l'arrêt général, l'assistant compris ;
  - le débit.
- **Bout en bout** : `tests/e2e/lot-17.spec.ts`. Alex crée un agent et range son jeton. L'agent lit, crée une tâche, propose de la placer dans l'agenda, et la proposition attend dans « À valider ». Une règle « Interdit », l'arrêt général puis la révocation valent tout de suite. axe tourne sur chaque page.

## Deuxième partie : Claude Desktop et Claude Code

- **Branche** : `lot-17-mcp` — livrée le 17 décembre 2026, pour recette. Mode d'emploi : [brancher-claude.md](../runbooks/brancher-claude.md).
- **Ce qui change pour Alex** :
  - à la création d'un agent, Réglages › Agents donne la commande de **Claude Code**, jeton compris ;
  - Réglages › Agents donne aussi **l'extension de Claude Desktop** (`sylas.mcpb`), avec l'adresse de SYLAS déjà remplie : un double-clic l'installe, puis on colle le jeton, que Claude Desktop range dans le trousseau ;
  - un encadré « Brancher Claude sur le Mac » rappelle les deux.
- **Comment** :
  - SYLAS sert le protocole MCP lui-même (`POST /api/agents/v1/mcp`, `src/actions/mcp.ts`) : une réponse JSON par requête, 202 pour une notification, origine étrangère refusée ;
  - Claude Code s'y branche en HTTP ;
  - Claude Desktop, qui ne lance que des serveurs locaux, passe par un pont sans logique ni dépendance (`mcp/server/index.js`). Claude Desktop le fait tourner avec son propre Node.
- **Outils** :
  - les lectures ouvertes à l'agent ;
  - `actions_disponibles`, `decrire_action` et `agir` plutôt qu'un outil par action (un agent peut avoir cent actions) ;
  - un « sur validation » répond « Pas fait : proposé à Alex », pour que Claude ne prétende jamais l'avoir fait.
- **L'archive** `.mcpb` est écrite par SYLAS (`src/lib/zip.ts`, ZIP sans compression, sans dépendance). Elle ne contient ni jeton ni secret.
- **Tests** :
  - `tests/unit/mcp.test.ts` : protocole, pont, archive ;
  - `tests/integration/mcp.integration.ts` : outils, actions seul, proposé et refusé, journal ;
  - `tests/e2e/lot-17.spec.ts` : Claude Code en HTTP, le vrai pont lancé comme par Claude Desktop, extension téléchargée.
- **À vérifier par Alex** :
  - installer l'extension dans Claude Desktop ;
  - lancer la commande de Claude Code ;
  - poser une question, puis voir l'appel dans le journal de l'agent.

  Le format de l'extension suit la spécification MCPB 0.3, mais il n'a pas été essayé dans Claude Desktop depuis ce conteneur.

## Suite

- **Partie 3** : l'assistant de SYLAS agit lui aussi par les actions (ses propositions restent), puis l'essai réel de Dot. Un point d'entrée public reste exclu par défaut (ADR 0047).

## Troisième partie : l'assistant par les actions, et l'essai de Dot

- **Branche** : `lot-17-assistant` — livrée le 17 décembre 2026, pour recette.
- **Ce qui change pour Alex** : l'assistant de SYLAS (chat et « Dis Siri, SYLAS ») peut maintenant faire ce que permet la matrice d'autonomie. Exemples : cocher ou modifier une tâche, écrire une note, ajouter une idée à la bucket list, ranger un objet.
  - « Seul » : c'est fait, et l'assistant le dit.
  - « Sur validation » : une proposition « SYLAS propose : … » attend dans « À valider ».
  - « Interdit » : refusé.

  Créer une tâche, un événement, fermer une tâche d'application ou bloquer un créneau restent des propositions (les outils `proposer_…`), comme avant.

- **Comment** :
  - trois outils, `actions_disponibles` (par module), `decrire_action` et `agir` (`src/actions/assistant.ts`, prompt `assistant-v2`) ;
  - l'assistant est l'agent `assistant` de la couche d'actions : même matrice, même audit, même arrêt général. L'arrêt coupe tous ses outils, lectures comprises ;
  - une conversation qui a lu un mail ou un document ne peut plus agir, comme elle ne pouvait déjà plus proposer.
- **Tests** : `tests/integration/assistant.integration.ts`. Il couvre :
  - une action faite seule, au nom de l'IA ;
  - une action proposée et pas faite ;
  - une action interdite, refusée ;
  - le blocage après la lecture d'un mail ;
  - l'arrêt général.
- **Essai de Dot** : [essai-de-dot.md](../runbooks/essai-de-dot.md). L'essai se fait avec un serveur MCP public de démonstration, jamais avec SYLAS. Vérifié le 17/12/2026 :
  - ChatGPT accepte des serveurs MCP personnels en mode développeur, avec OAuth ou sans authentification ;
  - OpenAI propose un tunnel sortant (« Secure MCP Tunnel ») sans port public, dont les offres et le prix ne sont pas publiés ;
  - rien ne dit encore si Dot utilise un connecteur personnel.

  Résultat de l'essai et décision d'Alex : _à remplir_.
