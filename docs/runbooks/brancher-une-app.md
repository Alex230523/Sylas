# Brancher une application au méga hub (contrat SYLAS)

Quand : pour Powerchair Manager (lot 2), puis Prêt, Volte et toute future application ; ou quand une application affiche « À réautoriser » (clé changée). Décision : [ADR 0021](../decisions/0021-contrat-sylas.md). Spécification : [packages/contrat-sylas/README.md](../../packages/contrat-sylas/README.md).

## 1. Côté application (une fois par application)

L'application doit implémenter le contrat SYLAS v1.0 sous `<base>/api/sylas/v1` : `GET /info`, `GET /tasks`, `GET /requests`, `GET /metrics` et, pour fermer des tâches depuis SYLAS, `POST /tasks/{id}/close` (capacité `close_task`). Le pas à pas développeur et une implémentation de référence sont dans le [README du contrat](../../packages/contrat-sylas/README.md). Pour le confier à l'agent de code de l'application : [PROMPT-APPLICATION.md](../../packages/contrat-sylas/PROMPT-APPLICATION.md), à coller après y avoir mis le nom et l'identifiant de l'application.

## 2. Créer la clé de SYLAS dans l'application

Dans l'application (réglages d'administration, section « SYLAS ») : **Créer une clé SYLAS**. Elle commence par `sylas_app_` et n'est affichée qu'une fois : la copier dans Bitwarden (élément « SYLAS — clé <application> »). L'application n'en garde que l'empreinte.

- **Powerchair Manager** : console de la plateforme › onglet **Opérateurs** › carte « Brancher SYLAS (méga hub) » (propriétaires de la plateforme seulement) › **Créer une clé SYLAS**. La carte affiche aussi l'adresse à donner à SYLAS.

## 3. Brancher dans SYLAS

1. SYLAS → **Réglages › Méga hub** → **Brancher une application**.
2. **Adresse de l'application** : son adresse HTTPS (ex. `https://pcm.example.test`, sans `/api/…`).
3. **Clé SYLAS** : celle de l'étape 2. **Contexte** : « Selon l'application » (Powerchair Manager → Powerchair Manager, Prêt → Prêt, Volte → Volte) ou un autre.
4. **Brancher l'application** : SYLAS essaie la clé (`/info`) avant de l'enregistrer. Message « … est branchée : première lecture dans la minute ».

Ensuite SYLAS lit l'application toutes les 5 minutes (tâches, demandes, indicateurs). Elle apparaît dans **Méga hub** avec ses indicateurs, et dans **Connecteurs** avec son interrupteur.

## 4. Vérifier

- **Méga hub** : les tâches ouvertes de l'application, triées par urgence (priorité × échéance) ; ses demandes d'utilisateurs ; ses indicateurs.
- **Fermer dans l'app** (si l'application le permet) sur une tâche de test : la tâche disparaît de SYLAS à la lecture suivante et est fermée dans l'application.
- Le lundi à 7 h 30, le **point hebdo** du méga hub résume chaque application.

## Changer la clé

Créer une nouvelle clé dans l'application, la coller dans Réglages › Méga hub (même adresse : l'application est mise à jour), vérifier la lecture, puis révoquer l'ancienne clé dans l'application.

## En cas de problème

| Message ou symptôme                                   | Cause probable et remède                                                                                                           |
| ----------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| « Clé refusée par l'application »                     | Clé révoquée, mal copiée, ou créée dans une autre instance de l'application.                                                       |
| « L'application ne répond pas au contrat SYLAS : … »  | Adresse fausse (mettre l'adresse de base, sans `/api/sylas/v1`), application arrêtée, ou réponse hors contrat (voir le détail).    |
| « Clé SYLAS invalide : elle commence par sylas_app_ » | Ce n'est pas une clé du contrat (un autre jeton de l'application ?).                                                               |
| Pas de bouton « Fermer dans l'app »                   | L'application n'annonce pas la capacité `close_task`, ou son connecteur est coupé (Connecteurs).                                   |
| Fermeture « en échec » après 5 essais (notification)  | Application en maintenance ou injoignable : la tâche reste ouverte ; refaire « Fermer dans l'app » une fois l'application revenue. |

## GitHub (activité des dépôts)

Le panneau **GitHub** du méga hub lit, en lecture seule, l'activité des dépôts choisis (pull requests, issues, exécutions des Actions) :

1. Sur GitHub : **Settings › Developer settings › Personal access tokens › Fine-grained tokens › Generate new token**. Nom `SYLAS`, expiration 1 an, **Only select repositories** (les dépôts à suivre), permissions **en lecture seule** : Contents, Pull requests, Issues, Actions, Metadata.
2. SYLAS → Réglages › Méga hub › **GitHub** : dépôts suivis (un `propriétaire/dépôt` par ligne) et jeton → **Brancher GitHub**. SYLAS vérifie le jeton et chaque dépôt avant d'enregistrer.
3. Avant l'expiration du jeton : en créer un nouveau et le coller ici (même formulaire, bouton « Mettre à jour »).
