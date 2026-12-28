# Audit du 27/12 : index utiles et clé primaire de `commitment_sources`

- **Date** : 27 décembre 2026
- **Branche** : `claude/audit-base-index`, partie de `main` (`c8272757`).
- **Demande d'Alex** : corriger ce que l'audit du 27/12 a trouvé. Ici les constats O3 (index) et B6 (clé primaire).

## Ce que l'audit disait, et ce qui est vrai

L'audit comptait **118 clés étrangères sans index**, dont 33 vers `items`. Le chiffre est exact, sa portée était surestimée. Une clé étrangère sans index ne coûte que dans deux cas :

1. la ligne visée est **supprimée** : PostgreSQL parcourt alors toute la table qui la référence ;
2. une requête **filtre** sur la colonne.

Relu dans le code :

- un élément (`items`) ne se supprime **jamais** (aucun `DELETE FROM items` : il s'archive). Les 33 clés vers `items` ne coûtent donc rien ;
- les contextes, les fiches et les connecteurs ne se suppriment pas non plus, ou une fois dans la vie de l'instance ;
- les grandes tables (`items`, `events`, `tasks`, `ai_calls`, `workouts`) ont déjà leurs index.

Ajouter 118 index aurait ralenti chaque écriture pour rien. La migration en ajoute **dix**, chacun pour une raison lue dans le code.

## Les dix index (migration `202612271828_audit_index_et_cle_primaire`)

| Index                                                                                                        | Sert à                                                                                                                                                                           |
| ------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `commitments_proof_entry`, `message_drafts_reply_to`, `message_sends_entry`, `mail_followup_decisions_entry` | Purge d'une conversation (`DELETE FROM message_entries WHERE thread_id = …`, seule suppression en masse) : sans eux, chaque message supprimé faisait parcourir ces quatre tables |
| `message_threads_person`                                                                                     | Conversations d'une personne (fiche, préparation d'un rendez-vous, import et fusion de contacts)                                                                                 |
| `message_threads_context`                                                                                    | Conversations d'un projet                                                                                                                                                        |
| `crm_relationships_person`                                                                                   | Relations d'une fiche lors d'une fusion (`person_item_id = … OR other_item_id = …` : seule la seconde colonne avait un index)                                                    |
| `crm_links_from_mention`, `crm_links_to_mention`, `calendar_participants_by_mention`                         | Rattachement d'une mention à une fiche                                                                                                                                           |

Les index sur une colonne souvent vide sont partiels (`WHERE … IS NOT NULL`).

## Clé primaire

`commitment_sources` était la seule table sans clé primaire. Elle reçoit une colonne `id` (uuid, remplie toute seule) ; le code n'a pas à changer.

## Effet attendu

Aucun changement visible. Sur une base de la taille d'aujourd'hui, le gain se mesure en millisecondes ; il grandit avec le nombre de conversations (purge) et de fiches (fusion). Non mesuré sur les données réelles d'Alex.

## Vérifié

- `tests/integration/audit-index.integration.ts` : chaque index existe et PostgreSQL s'en sert pour sa requête ; toutes les tables ont une clé primaire.
- `npm run db:check -- origin/main`, `npm run check`, `npm run test:integration`.
