# `src/domains` — modules métier

Vide au lot 0. À partir du lot 1, **un dossier par module** : `src/domains/tasks`, `src/domains/calendar`, `src/domains/mail`, `src/domains/crm`… (noms en anglais ; l'identifiant du module, en français, est celui de `src/lib/modules/registry.ts`).

## Un module = un contrat

Chaque module a, dans son dossier :

1. **`README.md`** : ce que fait le module, ses tables, les événements qu'il **émet** et ceux qu'il **écoute**, ses écrans, ses connecteurs, ses limites.
2. **Ses tables**, créées par ses migrations (`db/migrations/NNNN_<module>_….sql`), avec une clé vers `items(id)` pour chaque objet visible dans SYLAS.
3. **Ses fonctions** (TypeScript pur, comme `src/lib`) : elles écrivent leur table **et** `items` (via `createItem` / `upsertExternalItem`) **et** leurs événements, dans la même transaction.
4. **Ses écrans** dans `src/app/(owner)/<chemin-français>` et ses composants dans `src/components/<module>`.
5. **Ses tests** : unitaires, intégration, et un parcours de bout en bout.
6. **Son interrupteur** : passer son `status` à « en recette » puis « livré » dans `src/lib/modules/registry.ts` ; ses tâches de fond vérifient `isModuleEnabled`.
7. **Sa fiche** dans `docs/cahier-des-charges/<id>.md`, complétée au début du lot.

Ajouter un module ne touche pas aux autres : ils communiquent par les **liens** (`item_links`) et les **événements** (`events`), jamais en lisant directement les tables d'un autre module.

## Règles

- Mêmes règles que `src/lib` : pas de Next.js ni de React, connexion en paramètre, SQL paramétré, Zod aux entrées.
- Nouveaux types d'éléments, relations, événements et actions d'audit : dans les catalogues du socle (voir [CONTRIBUTING.md](../../CONTRIBUTING.md)).
- Les données sensibles (santé, papiers) sont chiffrées avec `encryptField` et exigent une connexion récente pour être consultées.
