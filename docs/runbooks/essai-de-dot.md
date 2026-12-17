# Essai réel de Dot (ChatGPT)

Quand : avant de décider si Dot (ChatGPT) peut travailler avec SYLAS. Décision : [ADR 0047](../decisions/0047-passerelle-des-agents.md), qui exclut tout point d'entrée public par défaut et renvoie la question à cet essai. Lot : [LOT-17](../lots/LOT-17.md).

**L'essai ne branche pas SYLAS.** Il vérifie seulement ce que Dot sait faire, avec un serveur MCP public de démonstration. Rien n'est payant, rien de SYLAS n'est exposé.

## Ce qu'on sait (vérifié le 17/12/2026)

- ChatGPT accepte des serveurs MCP personnels en **mode développeur** ([guide d'OpenAI](https://developers.openai.com/api/docs/guides/developer-mode)). Les transports acceptés sont SSE et HTTP en flux. L'authentification se fait par OAuth ou sans authentification : pas d'en-tête `Authorization` fixe, alors que c'est ce qu'utilisent les agents de SYLAS.
- OpenAI propose un **« Secure MCP Tunnel »** ([guide](https://developers.openai.com/api/docs/guides/secure-mcp-tunnels)) :
  - un programme (`tunnel-client`) tourne chez soi et ouvre une connexion **sortante** vers OpenAI ;
  - aucun port entrant, aucune adresse publique ;
  - il demande une clé de la plateforme d'OpenAI, et un espace ChatGPT relié au tunnel ;
  - le guide ne dit **ni quelles offres** y ont droit, **ni le prix**.
- Rien de public ne dit si **Dot** utilise un connecteur MCP personnel. D'où cet essai.

## L'essai (15 minutes, dans ChatGPT)

1. ChatGPT → Réglages → **Apps et connecteurs** → **Avancé** → activer le **mode développeur**. S'il n'apparaît pas dans ton offre, note-le : c'est déjà une réponse.
2. **Créer** un connecteur avec un serveur MCP **public de démonstration**, sans authentification, choisi dans la liste officielle des serveurs MCP. Pas SYLAS, et rien qui lise tes données.
3. Dans une conversation normale, vérifie que l'outil du connecteur répond.
4. Donne la même demande à **Dot**, puis une tâche récurrente qui a besoin de l'outil (« chaque matin, utilise <le connecteur> pour… »). Note :
   - Dot voit-il le connecteur ?
   - L'appelle-t-il seul, sans toi ?
   - Te demande-t-il une confirmation à chaque appel ?
5. Supprime le connecteur de démonstration.

## Après l'essai : ce qui se décide

Une ligne dans la section « Essai de Dot » de [LOT-17](../lots/LOT-17.md), avec ta décision. Trois issues possibles :

| Résultat                                       | Suite proposée                                                                                                                                                                                                                                                                                                |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Dot n'utilise pas de connecteur personnel      | Rien à brancher. Si tu le veux, SYLAS pourra t'envoyer le briefing du matin par mail, que Dot lira (ADR 0047) : pas encore construit.                                                                                                                                                                         |
| Dot l'utilise, mais le tunnel n'est pas offert | Un point d'entrée public reste exclu par défaut. Le reconsidérer serait une nouvelle décision, avec un service séparé, minuscule, avec OAuth (ADR 0047).                                                                                                                                                      |
| Dot l'utilise, et le tunnel est dans ton offre | Option à décider par toi : `tunnel-client` sur la machine de SYLAS, un agent « Dot » dans Réglages › Agents (modules choisis, débit, journal), et une authentification OAuth à ajouter à SYLAS. Avant tout : le prix, et ce que Dot garde en mémoire chez OpenAI (santé, journal et finances restent fermés). |

## Ce qui ne se fait pas

- Ouvrir SYLAS ou son API à Internet pour l'essai (Masterplan, « ce qui ne se négocie pas »).
- Souscrire une offre ou activer un service payant pour l'essai sans ta décision.
- Donner à Dot le jeton d'un agent de Claude : un agent = une application, un jeton.
