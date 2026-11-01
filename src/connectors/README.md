# `src/connectors` — connecteurs vers les sources externes

Le NAS **va chercher** les données (iCloud, Outlook, Gmail, banques, Strava…) ; aucune source n'écrit dans SYLAS ([ADR 0006](../../docs/decisions/0006-connecteurs.md)).

| Fichier                | Rôle                                                                                                                         |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `types.ts`             | Contrat `ConnectorDefinition` (`sync`, et `push` facultatif pour écrire vers la source), `SyncContext`, `ConnectorAuthError` |
| `registry.ts`          | `CONNECTOR_DEFINITIONS` (codés : `icloud-caldav`, `pcm-calendar`) et `CONNECTOR_CATALOG` (les 15 prévus)                     |
| `store.ts`             | Table `connectors` : configuration, secrets chiffrés, état, demandes de synchronisation, historique                          |
| `runner.ts`            | `runConnectorSync` (verrou, transaction, suivi, événements, délai de 5 minutes) et `runConnectorPush` (même verrou)          |
| `icloud-caldav.ts`     | Apple Calendar dans les deux sens (lot 1, ADR 0014) : lecture par `pullCalendars`, envoi par `pushOutbox`                    |
| `caldav/remote.ts`     | Adaptateur CalDAV (tsdav) du port `CalendarRemote` : découverte, ETag, écritures conditionnelles, refus d'identifiants       |
| `pcm-calendar.ts`      | Abonnement .ics de Powerchair Manager, lecture seule, ETag/304, lien secret                                                  |
| `calendar-accounts.ts` | Branchement depuis Réglages › Agenda : essaie les identifiants (ou le lien) avant d'enregistrer, audit                       |
| `notion/`              | Import Notion du lot 1 (lecture seule, ADR 0016) : client REST (`client.ts`), plan pur (`plan.ts`), écriture (`importer.ts`) |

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

- **Lecture seule** par défaut ; toute écriture vers la source attend une action validée par Alex, et se fait avec contrôle de version (ETag) pour ne jamais écraser un changement fait ailleurs.
- Droits minimaux demandés à chaque source.
- Jamais de secret ni de contenu complet (corps de mail) dans les logs ou les messages d'erreur.
- Respecter `ctx.signal` (abandon après 5 minutes).
- Un connecteur enregistré reste coupé tant qu'Alex ne l'active pas.
