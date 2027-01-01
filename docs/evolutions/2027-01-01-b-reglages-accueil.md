# 2027-01-01 — B — Réglages, étape 1 : un accueil rangé, une recherche, des états

Demande d'Alex : réarranger les Réglages pour qu'ils soient plus clairs et efficaces, avec des règles pour que ça dure, **sans retirer de fonctionnalité**. Maquette validée le jour même.

## Ce qui change pour Alex

- `/reglages` : les pages sont rangées en **sept groupes** au lieu d'une liste à plat.
- **Recherche** sur place (« strava », « signature », « plafond ») : sans accents ni majuscules, tous les mots doivent y être.
- Chaque service branché montre **son état** sur sa ligne.
- **« À régler »** en haut quand une source n'est pas passée ; le bouton mène au Centre des connecteurs.
- Trois liens de plus : Centre des connecteurs, Automatisations, liens de la wishlist (ils restent où ils sont).

## Ce qui ne change pas

Aucune page déplacée, aucune adresse changée, aucun réglage retiré. Aucune donnée touchée, aucune migration.

## Pour que ça dure

`src/lib/settings/registry.ts` est la seule liste ; `tests/unit/settings-registry.test.ts` refuse une page de réglage oubliée ou rangée deux fois. Règles complètes : `docs/cahier-des-charges/reglages.md`.
