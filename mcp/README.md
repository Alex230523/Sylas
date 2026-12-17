# `mcp` — Claude Desktop et Claude Code sur SYLAS (lot 17)

SYLAS parle le protocole MCP lui-même, derrière Tailscale : `POST /api/agents/v1/mcp`, avec le jeton d'un agent créé dans Réglages › Agents (`src/actions/mcp.ts`, sur la passerelle des agents `src/actions/gateway.ts`). Mode d'emploi : [docs/runbooks/brancher-claude.md](../docs/runbooks/brancher-claude.md).

- **Claude Code** s'y branche directement (`claude mcp add --transport http …`) : rien à installer.
- **Claude Desktop** ne lance que des serveurs locaux : ce dossier est son **extension** (`.mcpb`), un pont qui transmet chaque message à SYLAS. Réglages › Agents la sert toute prête (`GET /api/agents/extension`), avec l'adresse de SYLAS remplie ; Claude Desktop demande le jeton et le garde dans le trousseau du Mac.

## Fichiers

| Fichier             | Rôle                                                                                                                              |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `manifest.json`     | Manifeste de l'extension (format MCPB 0.3) : lance `server/index.js` avec l'adresse et le jeton en variables d'environnement      |
| `server/index.js`   | Le pont : JavaScript sans dépendance, HTTPS obligatoire (sauf `localhost`), 30 s par appel, messages d'erreur lisibles par Claude |
| `server/index.d.ts` | Types du pont, pour les tests ; pas dans l'extension                                                                              |

## Principes

- **Aucune logique dans le pont** : droits, matrice d'autonomie, débit et journal se décident chez SYLAS. Un pont modifié ne gagne rien.
- **Aucun point d'entrée public** : l'app Claude sur iPhone ou claude.ai (connecteurs distants) ne peut pas l'atteindre tant que SYLAS reste fermé à Internet. C'est voulu (ADR 0047).
- **Aucun secret dans l'extension** : le jeton est saisi dans Claude Desktop, jamais écrit dans l'archive.

## Tester

- `tests/unit/mcp.test.ts` : protocole, pont (jeton, 202, refus, panne), archive ZIP.
- `tests/integration/mcp.integration.ts` : outils d'un agent sur une vraie base.
- `tests/e2e/lot-17.spec.ts` : Claude Code en HTTP, le pont lancé comme le lance Claude Desktop, téléchargement de l'extension.
