# `src/connectors` — connecteurs vers les sources externes

Le NAS **va chercher** les données (iCloud, Outlook, Gmail, banques, Strava…) ; aucune source n'écrit dans SYLAS ([ADR 0006](../../docs/decisions/0006-connecteurs.md)).

| Fichier       | Rôle                                                                                                     |
| ------------- | -------------------------------------------------------------------------------------------------------- |
| `types.ts`    | Contrat `ConnectorDefinition` et `SyncContext`, erreur `ConnectorAuthError`                              |
| `registry.ts` | `CONNECTOR_DEFINITIONS` (connecteurs codés : aucun au lot 0) et `CONNECTOR_CATALOG` (les 15 prévus)      |
| `store.ts`    | Table `connectors` : configuration, secrets chiffrés, état, demandes de synchronisation, historique      |
| `runner.ts`   | Exécute une synchronisation de bout en bout (verrou, transaction, suivi, événements, délai de 5 minutes) |

## Écrire un connecteur (à partir du lot 1)

1. Créer `src/connectors/<type>/index.ts` (ex. `icloud-caldav`) qui exporte une `ConnectorDefinition` :
   - `configSchema` : réglages non secrets (adresse, calendriers choisis…) ;
   - `secretsSchema` : mots de passe d'application, jetons (chiffrés en base par `saveConnector`) ;
   - `sync(ctx)` : lire les nouveautés depuis `ctx.cursor`, appeler `ctx.upsertItem({ externalId, kind, title, … })` pour chaque objet, retourner le nouveau curseur (et `consentExpiresAt` si la source le donne).
2. L'ajouter à `CONNECTOR_DEFINITIONS` et passer son entrée du catalogue en « codé ».
3. Tests : un faux serveur (réponses enregistrées) ; vérifier l'idempotence (deux synchronisations → aucun doublon) et le passage « à réautoriser » (`ConnectorAuthError`). Modèle : `tests/integration/connectors.integration.ts`.

Le runner s'occupe du reste : transaction (rien d'importé à moitié), suivi dans `connector_runs`, état affiché dans le centre des connecteurs, événements `connector.sync_*`, alerte de la santé du système après 3 échecs.

## Règles

- **Lecture seule** par défaut ; toute écriture vers la source attend une action validée par Alex.
- Droits minimaux demandés à chaque source.
- Jamais de secret ni de contenu complet (corps de mail) dans les logs ou les messages d'erreur.
- Respecter `ctx.signal` (abandon après 5 minutes).
- Un connecteur enregistré reste coupé tant qu'Alex ne l'active pas.
