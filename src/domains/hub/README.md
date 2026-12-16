# `src/domains/hub` — module Méga hub business (lot 2)

Toutes les tâches, demandes d'utilisateurs et indicateurs des applications d'Alex (Parasport Manager, puis Prêt, Volte et toute future app) dans une seule liste, plus l'activité GitHub et le point hebdo. Cahier des charges : [docs/cahier-des-charges/mega-hub.md](../../../docs/cahier-des-charges/mega-hub.md). Décision : [ADR 0021](../../../docs/decisions/0021-contrat-sylas.md). Contrat : [packages/contrat-sylas/README.md](../../../packages/contrat-sylas/README.md).

Le connecteur `sylas-contract` (`src/connectors/sylas-contract.ts`) lit chaque application et appelle ce module dans la transaction de sa synchronisation ; le module ne fait aucun appel réseau.

## Fichiers

| Fichier       | Rôle                                                                                                                                                        |
| ------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `sync.ts`     | Rangement de ce qu'une application rapporte : tâches et demandes (éléments `app_task` / `app_request`, retrouvés par connecteur + identifiant), indicateurs |
| `requests.ts` | Applications connues (`HUB_APPS` : libellé, contexte), priorités ; demandes repérées dans un mail (`recordMailRequest`) et leur suivi                       |
| `close.ts`    | « Fermer dans l'app » : demande validée (`requestTaskClose`), boîte d'envoi (`hub_outbox`), envoi idempotent par le `push` du connecteur                    |
| `hub.ts`      | Lecture : liste par urgence ou par application, urgence d'une entrée (`hubUrgency`), applications et indicateurs, compteurs, activité GitHub                |
| `weekly.ts`   | Point hebdo du lundi (Claude Sonnet, sans outil)                                                                                                            |

## Tables (migration 0013)

| Table             | Contenu                                                                                                                                               |
| ----------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `hub_tasks`       | Tâche d'une application (clé = `items.id`) : connecteur, identifiant distant, état, priorité, échéance, lien, responsable, groupe, fermeture demandée |
| `hub_requests`    | Demande d'un utilisateur : origine (`app` par le contrat, `mail` par le tri), application, état, priorité, demandeur, date, lien                      |
| `hub_metrics`     | Indicateurs d'une application (clé, libellé, valeur, unité, période, tendance), remplacés à chaque lecture                                            |
| `hub_outbox`      | Fermetures validées à envoyer : un seul envoi en attente par tâche, `request_id` (clé d'idempotence du contrat), essais                               |
| `github_activity` | Pull requests, issues et exécutions des Actions des dépôts suivis (60 jours)                                                                          |

Le titre (et le résumé d'une demande), le contexte et la recherche ⌘K sont dans `items`.

## Événements

- **Émis** : `hub.request_received` (application, origine — jamais le contenu), `hub.request_status_changed` (nouvel état), `hub.task_close_requested`, `hub.task_closed`, `hub.task_close_failed`, plus `item.*` du socle.
- **Écoutés** : aucun ; la règle « Demandes utilisateurs → tickets » (`src/automations/builtin.ts`) écoute `mail.triaged` et appelle `recordMailRequest`.

## Fermer une tâche dans son application

1. Alex clique « Fermer dans l'app » (ou valide une proposition de l'assistant) → `requestTaskClose` : la tâche doit être ouverte, l'application doit annoncer `close_task` → ligne `hub_outbox` (avec un `request_id` neuf), `close_requested_at`, audit.
2. Le worker (`connector-push`) → `pushHubOutbox` : `POST /tasks/{id}/close` avec le même `request_id` à chaque essai ; une réponse perdue est rejouée sans fermer deux fois.
3. Succès → tâche « done » dans SYLAS, `hub.task_closed`. Échec : nouveaux essais espacés, notification après 5 échecs, la tâche reste ouverte.

L'écran n'affiche le bouton que si l'application sait fermer et que son connecteur est allumé (`canClose`).
