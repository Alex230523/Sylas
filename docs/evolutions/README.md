# Évolutions

Changements livrés **hors du découpage en lots** (corrections, améliorations demandées pendant une recette, mises à jour importantes), un fichier daté par évolution : `AAAA-MM-JJ-lettre-sujet.md` (ex. `2026-11-15-a-node-24.md`), sur le modèle de Powerchair Manager.

Chaque fiche dit : le périmètre, ce qui a changé (code, données, interface), les migrations éventuelles, les tests ajoutés, et ce qui reste à faire.

## L'index, c'est la liste des fichiers

On n'ajoute **aucune ligne** ici pour une évolution : le nom daté des fiches suffit à les classer (`ls docs/evolutions | sort -r`), et la pull request se retrouve depuis le commit de la fiche (`git log -- <fiche>`).

Pourquoi : ce fichier portait un tableau des évolutions livrées, et chaque pull request y ajoutait sa ligne au même endroit. Chaque fusion mettait donc toutes les autres en conflit. Le 9 décembre 2026, onze pull requests étaient bloquées par ce seul fichier. Git ne met jamais en conflit deux fichiers _ajoutés_ par deux branches.

## À planifier

| Sujet                                  | Pourquoi                                                                                                | Échéance                                |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------- | --------------------------------------- |
| Passer à la LTS suivante de Node.js    | Node.js 22 n'est plus maintenu après avril 2027 ([ADR 0001](../decisions/0001-stack-et-methode.md))     | Avant mars 2027                         |
| Export complet en formats ouverts      | Principe de portabilité du plan directeur (JSON, Markdown, ICS, CSV), zone sensible                     | Lot 1 ou évolution                      |
| Outil de re-chiffrement après rotation | Retirer une ancienne clé de `SYLAS_ENCRYPTION_KEYS` ([cles-et-secrets](../runbooks/cles-et-secrets.md)) | Avec le premier connecteur réel (lot 1) |
