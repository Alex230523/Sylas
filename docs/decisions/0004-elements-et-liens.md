# 0004 — Éléments universels, liens et contextes

- **Date** : 2026-10-31
- **Statut** : Acceptée ; complétée par [0046](0046-membres-et-espaces-partages.md) le 2026-12-15 (espaces partagés : les contextes ne sont pas des frontières de sécurité)
- **Lot** : 00

## Contexte

Le plan directeur : « chaque élément (personne, tâche, mail, événement, voyage, transaction, note, objet) peut être lié à n'importe quel autre. Chacun porte aussi un contexte ». Vingt modules arriveront sur dix lots ; il faut que les liens, la recherche et le journal marchent dès le premier, sans que chaque module réinvente tout.

## Décision

- Une table **`items`** commune : identifiant, type (`kind`), titre, résumé, contexte, source et identifiant externe, métadonnées JSON, date « métier » (`occurred_at`), archive, vecteur de recherche calculé.
- Chaque module garde **ses tables de détail** (échéance d'une tâche, montant d'une transaction) avec une clé vers `items(id)`, et écrit dans `items` par `createItem` / `upsertExternalItem` dans la même transaction.
- Une table **`item_links`** : lien orienté `de → vers` avec une **relation** nommée dans les deux sens (`prepares` : « Prépare » / « Préparé par »). `related` est symétrique et rangé dans un ordre fixe (CHECK en base) : pas de doublon A–B / B–A.
- Une table **`contexts`** (Perso, Tigerstorm, Powerchair Manager, Prêt, Volte, Homestead, Santé au départ), modifiable dans Réglages.
- Les catalogues de types et de relations sont en TypeScript (`src/lib/items/kinds.ts`, `relations.ts`), couvrant déjà tous les modules prévus : un lien peut viser un type futur sans migration.
- `(source, external_id)` est unique : une synchronisation rejouée ne crée jamais de doublon.

## Conséquences

- Recherche ⌘K, liens, contexte, journal et (plus tard) frise de vie et recherche par le sens fonctionnent pour tous les modules sans code supplémentaire.
- Une écriture dans un module = deux tables : discipline imposée par les fonctions du cœur.
- Supprimer un élément supprime ses liens (cascade) ; ses événements restent, sans référence.

## Alternatives écartées

- Des liens par paires de tables (`task_events`, `mail_people`…) : explosion combinatoire avec 20 modules.
- Un stockage tout-JSON (style document) : perdrait contraintes, jointures et index.
- Un graphe dédié (Neo4j…) : une base de plus à sauvegarder et sécuriser, sans besoin réel.
