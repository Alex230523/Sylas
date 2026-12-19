# Brancher Slack

Quand : pour voir dans **Aujourd'hui › Qui attend quoi** ce qui t'attend dans Slack (messages privés restés sans réponse, mentions), ou quand Slack affiche « À réautoriser ». Compter 10 minutes.

SYLAS lit seulement : il n'écrit jamais dans Slack, et rien de Slack ne part chez une IA.

## 1. Créer l'application interne

Sur [api.slack.com/apps](https://api.slack.com/apps), connecté à ton espace Slack :

1. **Create New App** → **From scratch** → nom `SYLAS`, espace : le tien → **Create App**.
2. C'est une application **interne** : elle ne sera jamais publiée. Elle garde donc les limites normales de l'API (les applications distribuées hors de la place de marché sont limitées à une requête par minute depuis mai 2025, pas les applications internes).

## 2. Lui donner les autorisations

**OAuth & Permissions** → **User Token Scopes** (pas « Bot Token Scopes ») → ajouter :

| Portée                               | Pour                                                             |
| ------------------------------------ | ---------------------------------------------------------------- |
| `im:read`, `im:history`              | tes conversations privées, et savoir si tu as répondu            |
| `mpim:read`, `mpim:history`          | les groupes privés                                               |
| `search:read`                        | trouver les messages qui te mentionnent                          |
| `channels:history`, `groups:history` | savoir si tu as répondu à une mention, dans son fil ou son canal |
| `users:read`                         | le nom de qui t'écrit                                            |

Aucune portée d'écriture (`chat:write` et autres) : SYLAS n'en a pas besoin.

## 3. L'installer et copier le jeton

1. **OAuth & Permissions** → **Install to Workspace** → **Autoriser**. Si ton espace demande l'accord d'un administrateur, demande-le.
2. Copier le **User OAuth Token** (il commence par `xoxp-`) dans Bitwarden (« SYLAS — Slack »).

## 4. Le donner à SYLAS

1. SYLAS → **Réglages › Messages** → panneau **Slack** (connexion récente demandée).
2. Coller le jeton → **Brancher Slack**. SYLAS l'essaie avant de le garder, chiffré ; il ne sera plus affiché.
3. Dans les dix minutes, **Aujourd'hui › Qui attend quoi › On t'attend** montre ce qui t'attend : **Slack** ouvre le message, **+ Tâche** en fait une tâche « Répondre à … » avec le lien, **Ignorer** le retire jusqu'au prochain message de la conversation.

## Ce que SYLAS relève

- Les **30 conversations privées** les plus actives : si le dernier message n'est pas de toi (les robots ne comptent pas), la conversation t'attend, avec le nombre de messages arrivés depuis ta dernière réponse.
- Les **mentions** des 14 derniers jours dans les canaux : une mention t'attend tant que tu n'as pas écrit après elle, dans son fil ou dans le canal.
- Ce qui a reçu ta réponse dans Slack disparaît au passage suivant (toutes les 10 minutes).

## En cas de problème

- **« jeton refusé par Slack »** : tu as copié le jeton du robot (`xoxb-`) ou un jeton révoqué. Copier le **User OAuth Token** (`xoxp-`).
- **« le jeton Slack n'a pas toutes les autorisations »** : une portée de l'étape 2 manque. L'ajouter, **Reinstall to Workspace**, puis coller le nouveau jeton.
- **Slack « À réautoriser »** : le jeton a été révoqué (application retirée, changement d'administrateur). Refaire l'étape 3, puis **Remplacer le jeton**.

Débrancher : couper le connecteur dans **Connecteurs**, puis **Remove App** sur api.slack.com/apps.
