# 2026-12-09 — G — Notes : index pgvector pour la recherche par le sens

Module : [Notes](../cahier-des-charges/notes.md). Décision : [ADR 0032](../decisions/0032-notes-blocs-et-recherche-locale.md) (mise à jour du 9 décembre 2026).

## Périmètre

La recherche par le sens comparait la question à **tous** les morceaux de notes. Le NAS a pgvector (image `pgvector/pgvector`) : un index HNSW trouve les plus proches sans tout parcourir. Rien ne change à l'écran ni dans les résultats.

## Ce qui a changé

- **Migration** `0030_notes_index_pgvector` : si l'extension `vector` est disponible, elle est créée avec l'index `note_chunks_embedding_384` (HNSW, produit scalaire) sur `embedding::vector(384)`, pour les seuls vecteurs de 384 dimensions (multilingual-e5-small). Sinon, ou sans droit de créer l'extension, rien n'est créé.
- **Cœur** (`src/domains/notes/semantic.ts`) : `semanticSearch` passe par l'index quand il existe et que la question a 384 dimensions (200 morceaux candidats, parcours itératif de pgvector 0.8 pour le filtre du modèle), puis garde le meilleur morceau de chaque note. Sinon, la comparaison complète d'avant. `noteVectorIndex` dit si l'index existe.
- Les vecteurs restent des `real[]` : aucune donnée à convertir, et le PostgreSQL embarqué du poste de dev marche comme avant.

## Tests

- Intégration (`notes.integration.ts`) : avec des vecteurs de 384 dimensions, l'index et la comparaison complète donnent le même classement et les mêmes scores ; l'index existe exactement là où pgvector est installé ; en CI (pgvector), le plan de la requête utilise bien l'index.

## Reste à faire

- Un autre modèle d'empreintes, d'une autre taille, demandera une migration pour un index à sa taille.
