# Notes

| Lot | Difficulté | Urgence | État                       | Identifiant |
| --- | ---------- | ------- | -------------------------- | ----------- |
| 7   | 4/5        | 3/5     | Livré, en recette (lot 07) | `notes`     |

Un éditeur à blocs où chaque note peut pointer vers n'importe quel élément de SYLAS.

## Fonctionnalités

- Éditeur à blocs type Notion. — **Livré** ([ADR 0032](../decisions/0032-notes-blocs-et-recherche-locale.md)) : titres, listes, cases à cocher, citations, code, séparateurs, liens ; « / » ouvre les blocs ; enregistrement automatique 1,5 s après la dernière frappe ; le serveur revalide tout le document.
- [[liens]] vers n'importe quel élément, rétroliens. — **Livré** : « [[ » cherche un élément (tâche, projet, voyage, contact, note…), la mention devient un lien « Mentionne » ; chaque note montre ce qui la mentionne.
- Voir les notes en graphe, comme dans Obsidian. — **Livré** (évolution du 9 décembre 2026, [ADR 0041](../decisions/0041-graphe-des-notes.md)) : Notes › Graphe (boules reliées par les liens, éléments mentionnés, recherche, zoom, la même chose en liste) et un graphe local sur chaque note.
- Catégories et modèles. — **Livré** : catégorie libre (proposée), filtre par catégorie ; quatre modèles fournis (réunion, lecture, projet, idée) et toute note marquée « modèle ».
- Notes de réunion créées depuis l'agenda. — **Livré** : « Prendre des notes » sur un événement ouvre sa note (une seule par événement).
- Mémo vocal transcrit. — **Livré** : dicté sur l'iPhone (Raccourci « Mémo pour SYLAS »), rangé avec la réunion en cours ou qui vient de finir, puis compte rendu.
- Recherche par le sens. — **Livré** : service local d'empreintes sur le NAS (profil « notes ») ; sans lui, la recherche par mots (plein texte français) reste.
- Citation du jour. — **Livré** : citations (auteur, thème, langue), une par jour au cockpit.
- Notes rangées par projet (demande d'Alex du 17 décembre 2026). — **Livré** : chaque note peut appartenir à une casquette ou un projet (Tigerstorm, Prêt…), choisi en la créant ou dans l'éditeur ; la liste a des filtres « Projets » à côté des catégories, et la fenêtre de chaque projet (Aujourd'hui, `/projets/[id]`) a un bloc « Notes ».
- Ligne → tâche. — **Livré** : le bouton « → Tâche » de la barre d'outils fait de la ligne du curseur (ou du texte choisi) une tâche du même projet ; la ligne garde un lien vers elle (« Mentionne »).
- Note rapide depuis le cockpit. — **Livré** : la capture d'Aujourd'hui a deux modes, Tâche et Note ; la première ligne est le titre, « #tigerstorm » range la note dans le projet.
- Épingler et supprimer depuis la liste. — **Livré** (17 décembre) : sur chaque carte.

- Lot 20 : une note de Notes d'Apple se partage vers SYLAS (Raccourci « Partager vers SYLAS », `nature: note`) et se range telle quelle, titrée par sa première ligne. — **Livré** ([runbook](../runbooks/raccourci-rappels-et-notes.md)).

## Données et connecteurs

Import Notion : bases « Notes » et « Resources » (pages et leur contenu), base des citations (`npm run import:notion -- --notes … --ressources … --citations …`, runbook [importer-depuis-notion.md](../runbooks/importer-depuis-notion.md)). Text Embeddings Inference sur le NAS (runbook [recherche-par-le-sens.md](../runbooks/recherche-par-le-sens.md)).

## Automatisations

| Automatisation          | Déclencheur → résultat                                                                             | Lot | État  |
| ----------------------- | -------------------------------------------------------------------------------------------------- | --- | ----- |
| Compte rendu de réunion | Mémo vocal après une réunion → transcription, compte rendu et tâches extraites, liés à l'événement | 7   | Livré |

La transcription est faite par l'iPhone ; Claude Sonnet lit le mémo **sans outil** et les tâches sont **proposées** dans l'Assistant.

## Éléments

Types inscrits dans la table `items` (catalogue `src/lib/items/kinds.ts`) : `note` (Note), `quote` (Citation).

## Liens avec les autres modules

Tous les modules (par les [[mentions]] et les liens universels), Agenda (notes de réunion), Assistant (tâches proposées), Homestead (dossier de transmission : notes de catégorie « Homestead »), Cockpit (citation du jour, notes épinglées).

## Notes

Les notes ne sont pas chiffrées : elles se cherchent. Rien de sensible n'a à y être (Santé, coffre et Journal sont chiffrés). Le texte d'une note ne part que vers le service d'empreintes du NAS ; seul le texte d'un mémo part chez Claude.

## Points ouverts

- Pièces jointes et images dans une note : pas au lot 7 (Documents les range).
- Partage d'une note : non prévu (SYLAS n'a qu'un utilisateur).

## Contrat du module

Détail technique : [src/domains/notes/README.md](../../src/domains/notes/README.md).

- **Tables** (migration 0022) : `notes`, `note_chunks`, `quotes` ; portée `notes` des jetons de capture ; fonction `sylas_dot`. Migration 0030 : extension pgvector et index HNSW `note_chunks_embedding_384`, seulement là où pgvector est disponible.
- **Événements émis** : `note.saved`, `note.memo_received`, `note.memo_summarized`, `import.notion_knowledge_completed`, plus `item.*` (dont le compte rendu relancé) et `link.*`.
- **Événements écoutés** : `note.memo_received` (« Compte rendu de réunion »).
- **Écrans** : `/notes` (filtres `?categorie=` et `?projet=`), `/notes/[id]`, `/notes/modeles`, `/notes/citations`, `/reglages/notes`, bouton « Prendre des notes » de `/agenda/evenements/[id]`, panneau « Notes » du cockpit, mode « Note » de la capture d'Aujourd'hui, bloc « Notes » de la fenêtre d'un projet.
- **Routes** : `/api/notes` (+ `/[id]`, `/[id]/compte-rendu`, `/reunion`, `/mentions`, `/sens`), `/api/citations` (+ `/[id]`), `/api/capture/note` (jeton de portée `notes`).
- **Prompt** : `src/ai/prompts/meeting-summary.ts` (usage « compte-rendu », Sonnet).
- **Worker** : tâche « notes-embeddings » toutes les 2 minutes (si le service est configuré).
- **Tests** : `tests/unit/notes.test.ts`, `tests/integration/notes.integration.ts`, parcours E2E « lot-7 ».
