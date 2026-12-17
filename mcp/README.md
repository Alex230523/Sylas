# `mcp` — serveur MCP pour Claude Desktop et Claude Code (prévu)

Vide au lot 0. Lot 17 : l'API qu'il utilisera existe (`/api/agents/v1`, jeton créé dans Réglages › Agents, voir [LOT-17](../docs/lots/LOT-17.md)) ; le serveur lui-même arrive dans la partie 2. Un petit serveur **MCP local** permettra à Claude Desktop ou Claude Code, sur l'ordinateur d'Alex, de travailler avec les données de SYLAS **à travers Tailscale** : dossier de subsides, plan de voyage, revue trimestrielle… (plan directeur, « Claude intégré »).

Principes prévus :

- le serveur tourne sur l'ordinateur d'Alex et parle à SYLAS par une API dédiée, protégée par un jeton propre au MCP et révocable ;
- outils en lecture d'abord ; toute action passe par les mêmes validations que dans l'interface ;
- chaque appel est inscrit au journal d'audit (auteur `ai`).

L'app Claude sur iPhone (connecteur distant) n'y aura pas accès tant que SYLAS reste fermé à Internet : c'est voulu.
