# 0021 — Le contrat SYLAS : une petite API que chaque application expose

- **Date** : 2026-12-02
- **Statut** : Acceptée
- **Lot** : 02

## Contexte

Powerchair Manager, Prêt et Volte ont chacun leur hub de gestion (tâches, demandes des utilisateurs, indicateurs). Le méga hub de SYLAS doit les rassembler dans une seule liste triée par urgence, rédiger un point hebdo, et fermer une tâche dans son application quand Alex le valide. Toute future application doit pouvoir s'y brancher « en ajoutant son adresse et sa clé », sans toucher au code de SYLAS. Le NAS n'accepte aucune connexion entrante ([ADR 0009](0009-hebergement-nas-tailscale.md)). Au démarrage du lot, Alex a choisi : le contrat côté SYLAS **et** son implémentation dans Powerchair Manager ; Prêt et Volte suivront.

## Décision

**Un contrat versionné, défini par des schémas Zod dans `packages/contrat-sylas/contrat.ts` (source de vérité) et décrit pour un humain dans `packages/contrat-sylas/README.md`. Chaque application l'implémente sous `<base>/api/sylas/v1` ; SYLAS va chercher, l'application ne pousse rien.**

- **Routes** : `GET /info` (identité, version du contrat, capacités), `GET /tasks` et `GET /requests` (pages de 500 au plus, `updatedSince` — inclusif — pour ne relire que les changements, `cursor` « par clé » pour la suite), `GET /metrics` (indicateurs : clé, libellé, valeur, unité, période, tendance), `POST /tasks/{id}/close` (seulement avec la capacité `close_task`).
- **Lecture des changements** : SYLAS passe la plus récente date vue moins 10 minutes. Une modification validée en retard dans l'application (transaction longue, horloge en arrière) est ainsi rattrapée ; relire un élément déjà connu ne change rien. Une application ne supprime jamais un élément vu : elle le passe à `cancelled` ou `closed`.
- **Authentification** : `Authorization: Bearer sylas_app_<43 caractères>`, une clé propre à SYLAS créée dans l'application, qui n'en garde que l'empreinte SHA-256. Dans SYLAS, la clé est chiffrée avec les secrets du connecteur ; SYLAS l'**essaie** (`/info`) avant d'enregistrer quoi que ce soit.
- **Idempotence de la fermeture** : chaque fermeture porte un `requestId` (UUID) ; rejouée avec la même valeur (réponse perdue), l'application ne ferme pas deux fois et renvoie la même réponse. Une tâche déjà fermée répond 200 avec son état. Côté SYLAS, la fermeture validée par Alex passe par une boîte d'envoi (`hub_outbox`), traitée par l'étape `push` du connecteur.
- **Versions** : une version 1.x n'ajoute que des champs ou des capacités **facultatifs** ; un client 1.0 ignore ce qu'il ne connaît pas. Un changement incompatible ouvrirait `/api/sylas/v2`.
- **Partage** : le fichier `contrat.ts` est **copié** tel quel dans chaque application (en-tête « copie de … v1.0 — ne pas modifier ici »), plutôt que publié en paquet npm : pas de registre privé à gérer pour trois applications ; un test de chaque côté vérifie les réponses contre les schémas.
- **Dans SYLAS** : un connecteur `sylas-contract` par application (lecture toutes les 5 minutes), des tables `hub_tasks`, `hub_requests`, `hub_metrics`, `hub_outbox` ; les tâches et demandes deviennent des éléments `app_task` et `app_request`, trouvables par ⌘K et liables au reste.

## Conséquences

- Brancher une nouvelle application = implémenter cinq routes et donner une clé à Alex ([runbook brancher-une-app](../runbooks/brancher-une-app.md)) ; aucun déploiement de SYLAS.
- Les données des applications restent chez elles ; SYLAS n'en garde qu'une copie de travail (titres, états, échéances), rafraîchie toutes les 5 minutes.
- Une application en maintenance (503) ou injoignable ne bloque rien : ses tâches restent affichées avec leur dernière lecture, et une fermeture attend (nouveaux essais, puis notification après 5 échecs).
- La fausse application des tests (`tests/support/fake-app.ts`) valide chacune de ses réponses avec les schémas du contrat : un écart entre le faux et le contrat fait échouer le test, pas la production.

## Alternatives écartées

- **Webhooks (l'application pousse vers SYLAS)** : exigerait d'exposer le NAS ou un relais sur Internet.
- **Accès direct à la base de chaque application** : couplage fort, droits trop larges, et chaque changement de schéma casserait SYLAS.
- **Un connecteur sur mesure par application** : chaque nouvelle application demanderait du code dans SYLAS ; le contrat inverse la dépendance.
- **Paquet npm privé** : un registre et des jetons à gérer ; la copie versionnée d'un fichier unique suffit tant qu'il change rarement.
- **GraphQL** : plus souple, mais plus lourd à implémenter dans chaque application pour cinq lectures simples.
