# `src/connectors` — connecteurs vers les sources externes

Le NAS **va chercher** les données (iCloud, Outlook, Gmail, applications du méga hub, GitHub, banques, Strava…) ; aucune source n'écrit dans SYLAS ([ADR 0006](../../docs/decisions/0006-connecteurs.md)).

| Fichier                                         | Rôle                                                                                                                                                                                                                |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `types.ts`                                      | Contrat `ConnectorDefinition` (`sync`, et `push` facultatif pour écrire vers la source), `SyncContext`, `ConnectorAuthError`                                                                                        |
| `registry.ts`                                   | `CONNECTOR_DEFINITIONS` (codés : `icloud-caldav`, `pcm-calendar`, `gmail`, `outlook-graph`, `sylas-contract`, `github`, `icloud-carddav`, `paperless`, `actual-budget`) et `CONNECTOR_CATALOG`                      |
| `store.ts`                                      | Table `connectors` : configuration, secrets chiffrés, état, demandes de synchronisation, historique                                                                                                                 |
| `runner.ts`                                     | `runConnectorSync` (verrou, transaction, suivi, événements, délai de 5 minutes) et `runConnectorPush` (même verrou)                                                                                                 |
| `icloud-caldav.ts`                              | Apple Calendar dans les deux sens (lot 1, ADR 0014) : lecture par `pullCalendars`, envoi par `pushOutbox`                                                                                                           |
| `caldav/remote.ts`                              | Adaptateur CalDAV (tsdav) du port `CalendarRemote` : découverte, ETag, écritures conditionnelles, refus d'identifiants                                                                                              |
| `pcm-calendar.ts`                               | Abonnement .ics de Powerchair Manager, lecture seule, ETag/304, lien secret                                                                                                                                         |
| `calendar-accounts.ts`                          | Branchement depuis Réglages › Agenda : essaie les identifiants (ou le lien) avant d'enregistrer, audit                                                                                                              |
| `notion/`                                       | Import Notion du lot 1 (lecture seule, ADR 0016) : client REST (`client.ts`), plan pur (`plan.ts`), écriture (`importer.ts`)                                                                                        |
| `oauth.ts`                                      | Lot 2 : OAuth 2.0 des boîtes mail (applications d'Alex, PKCE, `state` à usage unique, échange et renouvellement des jetons)                                                                                         |
| `mail-accounts.ts`                              | Lot 2 : brancher, régler, débrancher une boîte depuis Réglages › Mails ; vérification de l'adresse au retour                                                                                                        |
| `gmail.ts`, `google/`                           | Lot 2 : Gmail et Workspace (ADR 0018) : archive par tranches, `history`, envoi, rangement ; lecture d'un message Gmail. Lot 3 : téléchargement des pièces jointes à ranger dans Documents (`push`)                  |
| `outlook.ts`, `microsoft/`                      | Lot 2 : Outlook.com par Microsoft Graph : requêtes `delta` par dossier, brouillon de réponse puis envoi, déplacement. Lot 3 : pièces jointes à ranger (`push`)                                                      |
| `http-json.ts`                                  | Lot 2 : appels JSON communs (jeton Bearer réservé à la base prévue, nouveaux essais des lectures seulement, parallélisme borné)                                                                                     |
| `sylas-contract.ts`, `sylas-contract/client.ts` | Lot 2 : applications du méga hub par le contrat SYLAS (ADR 0021) : lecture paginée avec 10 minutes de relecture, indicateurs, fermetures idempotentes ; une réponse hors contrat est refusée avec le champ en cause |
| `hub-accounts.ts`                               | Lot 2 : brancher une application (clé essayée avant d'être gardée) ou GitHub depuis Réglages › Méga hub                                                                                                             |
| `github.ts`                                     | Lot 2 : activité des dépôts suivis (pull requests, issues, Actions), jeton en lecture seule                                                                                                                         |
| `icloud-carddav.ts`, `carddav/remote.ts`        | Lot 3 : contacts iCloud dans les deux sens (ADR 0023) : adaptateur CardDAV (tsdav) du port `ContactsRemote`, lecture par `pullContacts`, envoi par `pushContactOutbox`                                              |
| `contacts-accounts.ts`                          | Lot 3 : brancher les contacts depuis Réglages › Contacts (identifiants essayés avant d'être gardés, ou repris de l'agenda)                                                                                          |
| `paperless.ts`, `paperless/api.ts`              | Lot 3 : Paperless-ngx (ADR 0025, API v10) : fiches modifiées seulement, contrôle complet toutes les 6 heures, envoi des fichiers et suivi des tâches ; jeton réservé à l'adresse configurée                         |
| `documents-accounts.ts`                         | Lot 3 : brancher Paperless (jeton essayé avant d'être gardé) ; fichier d'un document Paperless ouvert depuis SYLAS                                                                                                  |
| `actual-budget.ts`                              | Lot 4 : un budget d'Actual Budget (ADR 0026) : lecture par `pullBudget`, envoi des catégories et synchro bancaire par `pushBudget` ; mot de passe refusé ou budget disparu → « à réautoriser »                      |
| `actual/api.ts`                                 | Lot 4 : adaptateur `ActualRemote` sur `@actual-app/api` (worker seulement) : chargée à la demande, un budget à la fois (verrou de processus), copie de travail en `tmpfs`, erreurs d'Actual traduites               |
| `actual/server.ts`                              | Lot 4 : API HTTP du serveur d'Actual pour le branchement (version, connexion, liste des budgets, déconnexion) ; adresse http(s) sans identifiants, pas de redirection suivie                                        |
| `finance-accounts.ts`                           | Lot 4 : suivre des budgets (mot de passe essayé), changer le mot de passe, l'entité d'un budget, la date d'un consentement bancaire                                                                                 |

## Écrire un connecteur

1. Créer `src/connectors/<type>.ts` (ou un dossier s'il y a plusieurs fichiers) qui exporte une `ConnectorDefinition` :
   - `configSchema` : réglages non secrets (adresse, calendriers choisis…) ;
   - `secretsSchema` : mots de passe d'application, jetons (chiffrés en base par `saveConnector`) ;
   - `sync(ctx)` : lire les nouveautés depuis `ctx.cursor`, appeler `ctx.upsertItem({ externalId, kind, title, … })` pour chaque objet (ou la fonction du module, qui range ses propres tables, en renvoyant alors `counts`), retourner le nouveau curseur (et `consentExpiresAt` si la source le donne) ;
   - `push(ctx)` (facultatif, connecteurs à double sens) : envoyer la boîte d'envoi du module, une transaction par changement, retour rapide s'il n'y a rien à envoyer.
2. L'ajouter à `CONNECTOR_DEFINITIONS` et passer son entrée du catalogue en « codé ».
3. Tests : un faux serveur (réponses enregistrées) ; vérifier l'idempotence (deux synchronisations → aucun doublon) et le passage « à réautoriser » (`ConnectorAuthError`). Modèle : `tests/integration/connectors.integration.ts`.

Le runner s'occupe du reste : transaction (rien d'importé à moitié), suivi dans `connector_runs`, état affiché dans le centre des connecteurs, événements `connector.sync_*`, alerte de la santé du système après 3 échecs.

## Règles

- **Lecture seule** par défaut ; toute écriture vers la source attend une action validée par Alex, et se fait sans risque de doublon ni d'écrasement : contrôle de version (ETag) pour l'agenda, vérification chez le fournisseur avant de renvoyer un mail, clé d'idempotence (`requestId`) pour les applications du méga hub, catégorie relue dans Actual avant d'écrire (lot 4).
- Droits minimaux demandés à chaque source.
- Jamais de secret ni de contenu complet (corps de mail) dans les logs ou les messages d'erreur.
- Respecter `ctx.signal` (abandon après 5 minutes).
- Un connecteur enregistré reste coupé tant qu'Alex ne l'active pas.
