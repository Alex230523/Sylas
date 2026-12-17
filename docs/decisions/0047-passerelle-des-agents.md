# 0047 — Passerelle des agents, MCP local d'abord, Dot après un essai réel

- **Date** : 2026-12-15
- **Statut** : Acceptée (mise en œuvre au lot 17)
- **Lot** : 13 (décision), 17 (mise en œuvre)
- **Complète** : [0015](0015-jetons-de-capture.md) ; lève l'écart du plan directeur sur le serveur MCP

## Contexte

Alex veut que Claude, ChatGPT et Dot travaillent avec SYLAS (Masterplan 2.0, §13), sans exposer le cockpit. Vérifié le 15/12/2026 : ChatGPT accepte des serveurs MCP personnels en mode développeur (OAuth ou sans authentification) ; Dot serait ouvert à ChatGPT Plus en Belgique, mais rien ne dit qu'il accepte un connecteur MCP personnel.

## Décision

- **Un agent = une identité** : portées, budget, débit, durée de validité, journal ; révocable d'un geste, avec un arrêt général. Pas de SQL, seulement les actions ([0045](0045-couche-d-actions.md)).
- **MCP local d'abord** : un serveur sur le Mac (Claude Desktop, Claude Code) qui parle à SYLAS par Tailscale. Lecture, et écriture par propositions.
- **Aucun point d'entrée public par défaut** (choix d'Alex du 15/12/2026). Dot reçoit, au besoin, le briefing par mail. La question revient avec le résultat d'un essai réel de Dot au lot 17 ; un point MCP public serait alors un service séparé, minuscule, avec OAuth.

## Conséquences

- Claude Desktop et Claude Code d'abord ; ChatGPT et Dot seulement après l'essai.
- Ce qu'un agent externe lit entre dans sa mémoire chez son fournisseur : santé, journal et finances ne lui sont pas ouverts.

## Mise en œuvre (lot 17, 17/12/2026)

- Partie 1 : agents (`agents`, jeton par agent, modules, débit, date de fin, journal `agent_calls`, arrêt général), API `/api/agents/v1` sur le serveur de SYLAS, derrière Tailscale ; santé, journal et finances fermés par le code et par la base.
- Partie 2 : SYLAS sert lui-même le protocole MCP (`/api/agents/v1/mcp`), toujours derrière Tailscale. Claude Code s'y branche directement ; Claude Desktop, qui ne lance que des serveurs locaux, par une extension-pont (`mcp/`, format `.mcpb`) sans logique ni secret. L'esprit de la décision est gardé : rien n'est public, le Mac parle à SYLAS par Tailscale, tout se décide chez SYLAS.

## Essai de Dot : préparé le 17/12/2026

- **Ce qui est vérifié chez OpenAI.** ChatGPT accepte des serveurs MCP personnels en mode développeur, avec OAuth ou sans authentification. OpenAI propose un « Secure MCP Tunnel » : une connexion **sortante** depuis chez soi, sans port ni adresse publique. Ses offres et son prix ne sont pas publiés.
- **L'essai** ([essai-de-dot.md](../runbooks/essai-de-dot.md)) vérifie avec un serveur public de démonstration si Dot utilise un connecteur personnel, sans brancher SYLAS. La suite (rien, ou le tunnel avec un agent « Dot » et OAuth) se décidera sur son résultat.

## Alternatives écartées

- **Ouvrir le cockpit à Internet pour les agents** : interdit par le Masterplan (§13).
- **Un accès SQL en lecture** : contourne les autorisations.
