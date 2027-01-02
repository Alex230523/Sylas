# 0054 — Noms de migrations horodatés, et les trois migrations Messages gardent leur nom

- **Date** : 2026-12-19
- **Statut** : Acceptée
- **Remplace en partie** : la règle 2 de [db/README.md](../../db/README.md) (« numéros croissants et uniques »)

## Contexte

Deux agents (Codex et Claude) ont travaillé en parallèle sur SYLAS. Les migrations Messages de Codex
ont été appliquées en production sur le Mac le 18/12 sous les noms `0059_liens_messages`,
`0060_messages_partages` et `0061_passerelle_messages`. Pendant ce temps, `main` a reçu ses propres
0059 à 0066 (remarques écartées, VO₂ max, propositions ignorées, factures payées, occurrence reportée,
habitudes, concentration).

Codex proposait de renommer ses trois fichiers en 0061 à 0063 et d'apprendre au migrateur à réécrire les
noms dans `schema_migrations`. Deux défauts :

- `main` avait déjà pris 0061 à 0064 entre-temps : le renommage tombait de nouveau sur des numéros pris ;
- réécrire l'historique de la production rend une ancienne image incompatible : son migrateur ne
  reconnaîtrait plus les noms et rejouerait les trois migrations (`CREATE TABLE shared_messages` échoue,
  le déploiement s'arrête).

Le fond du problème : un numéro choisi « le suivant du plus grand » est le même pour deux agents qui
créent une migration au même moment sur deux branches, avant que l'un ait publié.

## Décision

1. **Les trois migrations Messages gardent leur nom de production.** Elles sont listées dans
   `SHARED_LEGACY_NUMBERS` (`src/lib/db/migrations.ts`) : ce sont les seuls numéros que deux fichiers
   peuvent partager. Aucune ligne de `schema_migrations` n'est renommée ; dates et empreintes restent.
   Leur SQL ne touche que des tables à elles (`slack_waiting`, `shared_messages`, `message_receipts`, la
   portée des jetons) : l'ordre relatif avec les 0059 à 0066 de `main` est indifférent, ce que vérifie
   `tests/integration/messages-history.integration.ts` dans les deux sens (production du Mac, installation
   neuve depuis GitHub).
   Une paire s'y ajoute le 25/12/2026, `202612250949_contacts_operations_proches` et
   `202612250949_sante_frequence_cardiaque` (`SAME_MINUTE_PAIR`) : créées à la même minute, fusionnées à
   quelques secondes d'écart, sans table commune. Publiées, elles gardent leur nom.
   Une seconde paire le 02/01/2027, `202701020048_contacts_lien_sans_precision` et
   `202701020048_itineraires_google` (#414, #416, `SAME_MINUTE_PAIRS`) : même cause, même réponse. `main`
   ne migrait plus tant qu'elle n'était pas admise.
2. **Les nouvelles migrations portent l'heure UTC de leur création** : `AAAAMMJJHHMM_sujet.sql`, créées
   par `npm run db:new sujet`. Deux agents qui en créent une au même moment ne prennent le même nom que
   dans la même minute **et** sur le même sujet. Les numéros à quatre chiffres s'arrêtent à 0066
   (`LAST_LEGACY_NUMBER`) et passent avant les noms horodatés (`compareMigrationNames`).
3. **La CI compare chaque pull request à sa branche de base** (`npm run db:check -- origin/main`) :
   aucune migration de la base modifiée, renommée ou supprimée ; les nouvelles horodatées, plus récentes
   que celles de la base, pas dans le futur ; aucun nom en double. Le migrateur, lui, refuse toujours une
   empreinte modifiée.

## Conséquences

- La production ne bouge pas : au prochain déploiement, elle reçoit les 0059 à 0066 officielles et la
  première migration horodatée, sans rien rejouer.
- Une ancienne image reconnaît toujours ses trois migrations Messages. Elle ne connaît pas les nouvelles ;
  son migrateur les signale comme inconnues et ne les défait pas. Revenir à une image antérieure reste
  possible tant qu'aucune migration nouvelle n'a supprimé ce dont elle dépend (voir
  [docs/runbooks/mises-a-jour.md](../runbooks/mises-a-jour.md), retour arrière).
- Deux branches qui créent chacune une migration se fusionnent dans n'importe quel ordre. Si `main` reçoit
  entre-temps une migration plus récente que celle d'une branche, `db:check` le dit : on recrée la
  migration de la branche (`npm run db:new`) **avant** de fusionner — jamais après une application.
- On ne modifie jamais une empreinte, on ne supprime jamais une table ou une donnée pour régler un conflit
  de noms.

## Alternatives écartées

- **Renommer et réécrire `schema_migrations`** (proposition de Codex) : voir le contexte.
- **Réserver les numéros dans un fichier commun** : demande une publication avant chaque migration, et
  rate exactement le cas de deux agents hors ligne.
- **Un numéro par agent (plages)** : fragile dès qu'un troisième agent arrive, et l'ordre d'application
  ne suit plus l'ordre de création.
