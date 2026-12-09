# Évolutions

Changements livrés **hors du découpage en lots** (corrections, améliorations demandées pendant une recette, mises à jour importantes), un fichier daté par évolution : `AAAA-MM-JJ-lettre-sujet.md` (ex. `2026-11-15-a-node-24.md`), sur le modèle de Powerchair Manager.

Chaque fiche dit : le périmètre, ce qui a changé (code, données, interface), les migrations éventuelles, les tests ajoutés, et ce qui reste à faire.

## Livrées

| Date       | Évolution                                                                                                       | Pull request |
| ---------- | --------------------------------------------------------------------------------------------------------------- | ------------ |
| 2026-12-03 | [Thème « clair et calme »](2026-12-03-a-theme-clair-et-calme.md)                                                | n° 40        |
| 2026-12-09 | [Graphe des notes](2026-12-09-a-graphe-des-notes.md)                                                            | à venir      |
| 2026-12-09 | [Agenda : supprimer une seule date d'une série](2026-12-09-b-agenda-une-date-d-une-serie.md)                    | à venir      |
| 2026-12-09 | [Santé : graphiques des mesures](2026-12-09-d-graphiques-des-mesures.md)                                        | à venir      |
| 2026-12-09 | [Santé en trois espaces : tableau de bord, dossier médical, génome](2026-12-09-j-sante-en-trois-espaces.md)     | à venir      |
| 2026-12-09 | [Menu en six sections, onglets des modules](2026-12-09-k-menu-en-sections.md)                                   | à venir      |
| 2026-12-09 | [Graphiques dans les modules : tâches faites, budget du Homestead](2026-12-09-m-graphiques-dans-les-modules.md) | à venir      |

## À planifier

| Sujet | Pourquoi | Échéance |
| Passer à la LTS suivante de Node.js | Node.js 22 n'est plus maintenu après avril 2027 ([ADR 0001](../decisions/0001-stack-et-methode.md)) | Avant mars 2027 |
| Export complet en formats ouverts | Principe de portabilité du plan directeur (JSON, Markdown, ICS, CSV), zone sensible | Lot 1 ou évolution |
| Outil de re-chiffrement après rotation | Retirer une ancienne clé de `SYLAS_ENCRYPTION_KEYS` ([cles-et-secrets](../runbooks/cles-et-secrets.md)) | Avec le premier connecteur réel (lot 1) |
