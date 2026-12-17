# Brancher Claude Desktop et Claude Code sur SYLAS

Quand : pour que Claude, sur le Mac, lise et agisse dans SYLAS avec les droits que tu lui donnes. Décisions : [ADR 0047](../decisions/0047-passerelle-des-agents.md), [ADR 0050](../decisions/0050-matrice-d-autonomie.md). Lot : [LOT-17](../lots/LOT-17.md). Rien n'est payant, rien n'est ouvert à Internet.

Le Mac doit être sur **Tailscale** (le même réseau que SYLAS) : Claude parle à `https://sylas.<tailnet>.ts.net`, comme ton navigateur.

## 1. Créer un agent

1. SYLAS → **Réglages › Agents** (Face ID si la connexion date de plus de 30 minutes).
2. Un agent par application : par exemple « Claude Desktop du Mac », puis « Claude Code du Mac ». Ainsi, chacun a son journal et se révoque seul.
3. Coche les **modules** à lui ouvrir. Santé, journal et finances ne sont jamais proposés : ce que Claude lit entre dans sa mémoire chez Anthropic.
4. Débit et durée : 20 appels par minute, 300 par jour et 90 jours conviennent pour commencer.
5. **Créer l'agent** : le jeton (`sylas_agt_…`) n'est montré **qu'une fois**. Garde la page ouverte pendant l'étape 2.

## 2a. Claude Desktop

1. Dans l'encadré du jeton : **l'extension SYLAS** → le fichier `sylas.mcpb` se télécharge. L'adresse de SYLAS y est déjà ; l'extension ne contient aucun secret.
2. Ouvre le fichier (double-clic) : Claude Desktop propose d'installer l'extension « SYLAS ».
3. Colle le jeton dans « Jeton de l'agent ». Claude Desktop le range dans le trousseau du Mac. Laisse l'adresse telle quelle.
4. Active l'extension. Dans une conversation, l'icône des outils montre ceux de SYLAS.

Claude Desktop fait tourner l'extension avec son propre Node : rien d'autre à installer.

## 2b. Claude Code

Dans le Terminal du Mac, la commande montrée avec le jeton (elle le contient déjà) :

```bash
claude mcp add --transport http sylas https://sylas.<tailnet>.ts.net/api/agents/v1/mcp --header "Authorization: Bearer sylas_agt_…"
```

Puis `claude mcp list` : « sylas » doit être « connected ». Claude Code garde le jeton dans sa configuration (`~/.claude.json`) : un jeton à part pour Claude Code, révocable seul, limite la casse si ce fichier fuit.

## 3. Vérifier

1. Demande à Claude : « Quelles sont mes tâches à venir dans SYLAS ? ».
2. Réglages › Agents → l'agent → **Journal** : l'appel apparaît (« lecture · lister_taches · fait »).
3. Demande-lui de créer une tâche : elle apparaît dans SYLAS. Demande-lui de la placer dans l'agenda : il répond que c'est **proposé**, et la proposition attend dans « À valider ».

## Ce que Claude peut faire

- **Lire** : la recherche (réduite aux modules ouverts), les tâches, l'agenda, la météo ; les mails, les colis, le méga hub et les documents lus si ces modules sont ouverts. Le contenu venu de l'extérieur lui arrive marqué comme donnée, jamais comme ordre.
- **Agir** : trois outils.
  - `actions_disponibles` liste ce qu'il peut faire et la règle de chaque action : « seul » ou « sur validation ».
  - `decrire_action` donne ce qu'il doit envoyer.
  - `agir` fait l'action, ou la propose à Alex.
- **Rien d'autre** : pas de SQL, pas de santé, pas de proches, pas de réglage de ses propres droits.

Les règles se changent action par action dans Réglages › Agents (« Règles par action »).

## En cas de problème

| Symptôme dans Claude                                      | Cause, remède                                                                                            |
| --------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| « SYLAS : injoignable : Tailscale est-il actif… »         | Tailscale coupé sur le Mac, ou SYLAS éteint. Ouvrir `https://sylas.<tailnet>.ts.net` dans le navigateur. |
| « jeton refusé : révoqué, expiré ou mal recopié »         | Créer un nouvel agent (ou prolonger l'agent s'il a expiré, puis recoller le jeton s'il a été perdu).     |
| « refusé par SYLAS (arrêt général…) »                     | Arrêt général posé : Réglages › Agents → **Reprendre les agents**.                                       |
| « trop d'appels »                                         | Débit dépassé : attendre une minute, ou relever le débit de l'agent.                                     |
| « Refusé : le module « … » n'est pas ouvert à cet agent » | Ouvrir le module à l'agent, si c'est voulu.                                                              |

## Arrêter ou retirer

- **Arrêter tout de suite** : Réglages › Agents → **Arrêter tous les agents** (l'assistant de SYLAS compris). **Reprendre** quand c'est réglé.
- **Retirer un agent** : **Révoquer**. Son jeton ne vaut plus rien, même dans Claude. Dans Claude Desktop, désinstaller aussi l'extension ; dans Claude Code, `claude mcp remove sylas`.
