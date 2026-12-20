# Worker : une synchronisation lente ne le fait plus tomber (20/12/2026)

Hors plan. Premier point de l'audit du 20/12/2026 (optimisation, bugs, sécurité).

## Le problème

`runConnectorSync` garde une transaction ouverte pendant les appels réseau du connecteur. Le pool coupe une transaction inactive après 30 s (`idle_in_transaction_session_timeout`, `src/lib/db`). Un fournisseur qui fait attendre 30 s ou plus (un 429 avec `Retry-After: 30`, un délai Strava ou Notion, un flux lent, le Mac qui sort de veille) suffisait donc à ce que PostgreSQL ferme la connexion. Reproduit avec un connecteur factice de 32 s :

- la synchronisation levait une erreur au lieu de rendre un échec ; les connecteurs suivants du même passage étaient sautés ;
- le connecteur gardait 0 échec et aucun message : la sonde « connecteurs » ne pouvait pas alerter ;
- la ligne de `connector_runs` restait « en cours » pour toujours ;
- la connexion fermée émettait une erreur que personne n'écoutait : le worker s'arrêtait sans rien écrire, et Docker le relançait.

## Ce qui change

- `src/connectors/runner.ts`
  - la transaction d'une synchronisation porte son propre délai d'inactivité : celui de la synchronisation (5 min) plus une minute, pour cette transaction seulement (`SET LOCAL`) ; le reste de SYLAS garde 30 s ;
  - la connexion de la synchronisation (et celle du verrou d'un envoi) a un écouteur d'erreur ; une connexion perdue ne retourne pas dans le pool ;
  - l'échec s'enregistre par une autre connexion, dans une seule transaction (état du connecteur, ligne de suivi, événement `connector.sync_failed`) : il est compté même si la connexion de la synchronisation est tombée, avec le message « connexion à la base perdue pendant la synchronisation » ;
  - `closeInterruptedRuns` : clôt en échec les suivis restés « en cours ».
- `scripts/worker.ts` : appelle `closeInterruptedRuns` au démarrage ; écrit au journal une erreur non interceptée ou une promesse rejetée sans suite avant de s'arrêter (Docker relance).
- `src/lib/notifications/push.ts` : un envoi Web Push abandonne après 10 s ; il se fait dans la transaction du journal d'événements, qu'un service muet aurait retenue.

Aucune migration. Aucun changement d'interface.

## Tests

`tests/integration/connectors.integration.ts` : le délai d'inactivité vu dans la transaction d'une synchronisation (et les 30 s inchangées ailleurs) ; une connexion fermée par PostgreSQL en pleine synchronisation donne un échec compté, un suivi clos, rien d'importé, et le passage suivant tourne ; les suivis « en cours » sont clos une seule fois.

## Reste à faire

- Sortir le réseau des connecteurs de la transaction (écritures en lots courts) : tant qu'une synchronisation longue est ouverte, les consommateurs du journal d'événements attendent sa fin (alertes iPhone, automatisations). C'est le point B de l'audit.
- Les autres points de l'audit : `claude/sylas-audit-2026-12-20.md` dans le projet Claude d'Alex.
