# `src/domains` — modules métier

Un dossier par module, à partir du lot 1 (noms en anglais ; l'identifiant du module, en français, est celui de `src/lib/modules/registry.ts`).

| Dossier        | Module                                                                                | Lot      | Contrat                                                      |
| -------------- | ------------------------------------------------------------------------------------- | -------- | ------------------------------------------------------------ |
| `tasks/`       | Tâches (`taches`)                                                                     | 1        | [README](tasks/README.md)                                    |
| `calendar/`    | Agenda (`agenda`)                                                                     | 1        | [README](calendar/README.md)                                 |
| `mail/`        | Mails + tri IA (`mails`)                                                              | 2        | [README](mail/README.md)                                     |
| `assistant/`   | Assistant SYLAS (`assistant`)                                                         | 2        | [README](assistant/README.md)                                |
| `hub/`         | Méga hub business (`mega-hub`)                                                        | 2        | [README](hub/README.md)                                      |
| `crm/`         | CRM perso/pro (`crm`)                                                                 | 3        | [README](crm/README.md)                                      |
| `health/`      | Santé (`sante`)                                                                       | 3        | [README](health/README.md)                                   |
| `documents/`   | Documents et admin (`documents`)                                                      | 3        | [README](documents/README.md)                                |
| `finances/`    | Finances (`finances`)                                                                 | 4        | [README](finances/README.md)                                 |
| `sport/`       | Sport (`sport`)                                                                       | 5        | [README](sport/README.md)                                    |
| `journal/`     | Journal et habitudes (`journal`)                                                      | 5        | [README](journal/README.md)                                  |
| `travel/`      | Voyages et souvenirs (`voyages`)                                                      | 6        | [README](travel/README.md)                                   |
| `halloffame/`  | Objectifs et Hall of Fame (`hall-of-fame`)                                            | 6        | [README](halloffame/README.md)                               |
| `objectives/`  | Objectifs réunis : lecture seule des objectifs des autres modules (`hall-of-fame`)    | hors lot | [README](objectives/README.md)                               |
| `notes/`       | Notes (`notes`)                                                                       | 7        | [README](notes/README.md)                                    |
| `homestead/`   | Homestead (`homestead`)                                                               | 7        | [README](homestead/README.md)                                |
| `inventory/`   | Inventaire digital (`inventaire`)                                                     | 8        | [README](inventory/README.md)                                |
| `home/`        | Maison connectée (`maison-streameo`)                                                  | 9        | [README](home/README.md)                                     |
| `streameo/`    | Streameo (`maison-streameo`)                                                          | 9        | [README](streameo/README.md)                                 |
| `budget/`      | Budget de SYLAS (Réglages › Budget, sans interrupteur)                                | 13       | [README](budget/README.md)                                   |
| `business/`    | Fenêtres des projets (défraiements, sponsors, versements)                             | 14B      | [README](business/README.md)                                 |
| `members/`     | Proches invités et espaces partagés (Réglages › Proches)                              | 16       | [README](members/README.md)                                  |
| `offline/`     | Hors ligne : copie de l'appareil (page Hors ligne)                                    | 19       | [README](offline/README.md)                                  |
| `cockpit/`     | Fenêtres d'Aujourd'hui : lecture à l'ouverture (`cockpit`)                            | PU 18    | [README](cockpit/README.md)                                  |
| `appearance/`  | Apparence : thème, fond, transparence, rail, largeurs de colonnes (socle)             | V7 03    | [ADR 0056](../../docs/decisions/0056-theme-givre-et-rail.md) |
| `writing/`     | Assistant de rédaction commun (Mails, puis Messages)                                  | V7 07D   | [README](writing/README.md)                                  |
| `search/`      | Recherche universelle et « Poser la question » (Mails, Messages, Contacts, Documents) | V7 08A   | [README](search/README.md)                                   |
| `transform/`   | « Transformer en… » : un élément depuis un mail ou un message                         | V7 10B   | [README](transform/README.md)                                |
| `engagements/` | Promesses, changements de programme et décisions repérés dans Mails et Messages       | V7 12C   | [README](engagements/README.md)                              |
| `meetings/`    | Préparer un rendez-vous : personnes, échanges, engagements, documents d'une date      | V7 10C   | [README](meetings/README.md)                                 |

Le centre d'automatisations (`automatisations`, lot 2) n'a pas de dossier ici : il relie les modules, il vit dans [`src/automations`](../automations/README.md). L'IA (passerelle, prompts, jeu de test) est dans [`src/ai`](../ai/README.md).

## Un module = un contrat

Chaque module a, dans son dossier :

1. **`README.md`** : ce que fait le module, ses tables, les événements qu'il **émet** et ceux qu'il **écoute**, ses écrans, ses connecteurs, ses limites.
2. **Ses tables**, créées par ses migrations (`db/migrations/NNNN_<module>.sql`), avec une clé vers `items(id)` pour chaque objet visible dans SYLAS.
3. **Ses fonctions** (TypeScript pur, comme `src/lib`) : elles écrivent leur table **et** `items` (via `createItem` / `updateItem` / `upsertExternalItem`) **et** leurs événements, dans la même transaction.
4. **Ses écrans** dans `src/app/(owner)/<chemin-français>` et ses composants dans `src/components/<module>`.
5. **Ses tests** : unitaires, intégration, et un parcours de bout en bout.
6. **Son interrupteur** : passer son `status` à « en recette » puis « livré » dans `src/lib/modules/registry.ts` ; ses tâches de fond vérifient `isModuleEnabled`.
7. **Sa fiche** dans `docs/cahier-des-charges/<id>.md`, complétée au début du lot.

Ajouter un module ne touche pas aux autres : ils communiquent par les **liens** (`item_links`), les **événements** (`events`) et leurs **fonctions publiques**, jamais en lisant directement les tables d'un autre module. Ce qui relie deux modules (ex. « un événement de l'agenda crée des tâches ») vit dans `src/automations`.

## Règles

- Mêmes règles que `src/lib` : pas de Next.js ni de React, connexion en paramètre, SQL paramétré, Zod aux entrées.
- Nouveaux types d'éléments, relations, événements et actions d'audit : dans les catalogues du socle (voir [CONTRIBUTING.md](../../CONTRIBUTING.md)).
- Les fichiers purs (sans base) sont séparés des autres : un composant client peut les importer (ex. `tasks/quick-add.ts` pour l'aperçu de la saisie rapide).
- Les données sensibles (santé, papiers) sont chiffrées avec `encryptField` (ou `encryptBytes` pour un fichier), avec un contexte propre à leur ligne et à leur colonne, et exigent une connexion récente pour être consultées (ADR 0024, 0025).
