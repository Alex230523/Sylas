# 0055 — Contrats de couverture lus sur place, sans IA

- **Date** : 2026-12-20
- **Statut** : Acceptée
- **Lot** : plan unique, étape 37

## Contexte

Alex veut une fiche de sa mutuelle (et, à l'étape 38, de l'assurance de son employeur) : organisme, période, garanties, exclusions, justificatifs, procédure, délais. Le contrat est souvent rangé en catégorie « Santé », que Claude ne lit jamais (ADR 0024, ADR 0052), et le plan demande « aucun envoi externe implicite » et une source (page et extrait) pour chaque valeur. Une valeur inventée ou supposée (une échéance, un plafond) serait pire qu'une case vide.

## Décision

La fiche de couverture se remplit par une **lecture locale à règles** (`src/domains/documents/coverage-extract.ts`) sur le texte de chaque page, extrait par `unpdf` sur la machine de SYLAS. Aucun fournisseur d'IA, aucun réseau, quelle que soit la catégorie du document.

- Chaque valeur lue garde sa page et sa ligne ; elle est « proposée » jusqu'à ce qu'Alex la relise (« vérifiée ») ou la corrige (« saisie »).
- Ce qui manque, se contredit ou ne se lit pas est « à vérifier », sans valeur devinée.
- La lecture est interdite (saisie à la main) pour un papier d'identité, un document resté dans Paperless (SYLAS ne le rapatrie pas) et une photo (pas de reconnaissance de texte locale).
- Aucune échéance, tâche ni proposition ne naît d'une lecture : la fin de couverture devient l'échéance du document seulement quand Alex l'a vérifiée ou saisie.
- La fiche est chiffrée (`document:<id>:coverage`) et ne s'ouvre qu'après une connexion récente ; ses actions sont fermées aux agents.

## Conséquences

- Les contrats à la mise en page inhabituelle donnent plus de « à vérifier » qu'un modèle de langage n'en laisserait ; c'est voulu : Alex saisit, et rien de faux n'est affirmé.
- Un scan reste à saisir à la main tant qu'il n'y a pas de reconnaissance de texte locale (à revoir si Paperless, qui en a une, devient la source).
- Les règles se testent sans réseau (`tests/unit/couverture-37.test.ts`) ; une nouvelle formulation se corrige en ajoutant un libellé.

## Alternatives écartées

- **Faire lire le contrat par Claude** (ADR 0052) : interdit pour la santé, et une réponse de modèle ne donne pas de lien sûr entre une valeur et sa ligne.
- **Ollama en local** : rien ne sortirait du réseau, mais la sortie d'un modèle reste à recouper ligne à ligne, et le Mac n'a pas toujours Ollama allumé. Pourra servir plus tard à proposer, jamais à remplir seul.
- **Rapatrier le fichier de Paperless pour le lire** : un envoi implicite de plus entre deux services ; la saisie à la main suffit pour ces cas.
