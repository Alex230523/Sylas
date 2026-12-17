# `src/domains/notes` — module Notes (lot 7)

Les notes à blocs, leurs `[[liens]]` et rétroliens, les modèles, les notes de réunion, le mémo vocal et son compte rendu, les citations et la recherche par le sens. Cahier des charges : [docs/cahier-des-charges/notes.md](../../../docs/cahier-des-charges/notes.md). Décision : [ADR 0032](../../../docs/decisions/0032-notes-blocs-et-recherche-locale.md).

TypeScript pur comme tout le cœur (ADR 0002). L'éditeur (TipTap) vit dans `src/components/notes/` ; ici, le document n'est qu'un JSON **revalidé**. La règle « Compte rendu de réunion » est dans `src/automations/knowledge-reminders.ts`, son prompt dans `src/ai/prompts/meeting-summary.ts`, le client du service d'empreintes dans `src/connectors/embeddings/tei.ts`.

## Fichiers

| Fichier                       | Rôle                                                                                                                                                                                                                                           | Pur ?             |
| ----------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------- |
| `doc.ts`                      | Le document d'une note : validation bloc par bloc (`parseNoteDoc`), liens sûrs, texte brut, mentions, document depuis un texte, petits constructeurs de blocs, ajout en fin, mots, extrait                                                     | oui               |
| `format.ts`                   | Modèles fournis (réunion, lecture, projet, idée), catégories proposées, découpage d'un texte en morceaux pour la recherche par le sens, note rapide du cockpit (`splitQuickNote`)                                                              | oui               |
| `graph.ts`, `graph-format.ts` | Graphe des notes ([ADR 0041](../../../docs/decisions/0041-graphe-des-notes.md)) : notes et éléments mentionnés, traits `mentions` (lecture) ; voisins, filtres, graphe local, mise en place par forces (pur)                                   | `graph-format.ts` |
| `notes.ts`                    | Notes : création (vide, depuis un modèle, importée), modification (mentions tenues à jour), retrait, liste et plein texte, catégories, projets (`noteContexts`, filtre `contextId`), note de réunion (une par événement), rétroliens, mentions | non               |
| `memo.ts`                     | Mémo vocal : réunion en cours, réception (note rattachée), file du compte rendu, compte rendu ajouté à la note, échecs et relance                                                                                                              | non               |
| `quotes.ts`                   | Citations : ajout (ou import), liste, retrait, citation du jour (stable dans la journée)                                                                                                                                                       | non               |
| `semantic.ts`                 | Recherche par le sens : port `Embedder`, notes à recalculer (empreinte du texte), morceaux et vecteurs, recherche (par l'index pgvector s'il existe, sinon complète), état                                                                     | non               |

## Tables (migration 0022)

| Table         | Contenu                                                                                                                                                                        |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `notes`       | Une note par élément `note` : document (JSON ≤ 512 Ko), texte brut, catégorie, épinglée, modèle, événement de la réunion, source (`sylas`, `notion`, `memo`), mémo et son état |
| `note_chunks` | Les morceaux d'une note et leur vecteur (`real[]`), avec le modèle qui l'a calculé                                                                                             |
| `quotes`      | Une citation par élément `quote` : texte, auteur, thème, langue                                                                                                                |

La fonction SQL `sylas_dot(real[], real[])` donne le produit scalaire de deux vecteurs (le cosinus, puisqu'ils sont normalisés). `capture_tokens.scope` accepte `notes`.

## Événements

- **Émis** : `note.saved` (créée ou non, mots, liens), `note.memo_received`, `note.memo_summarized` (nombre de tâches), `import.notion_knowledge_completed` (nombres), plus `item.*` (dont `item.updated` avec `memo` quand le compte rendu d'un mémo est relancé) et `link.*` (mentions). Jamais un titre ni un texte.
- **Audit** : `notes.note_removed`, `notes.quote_removed`.
- **Écoutés** : `note.memo_received` → « Compte rendu de réunion ».

## Règles

- Le serveur revalide tout document reçu ; un bloc ou un lien non permis est **refusé**.
- Une mention vers un élément qui n'existe plus reste dans le texte, sans lien.
- Une seule note de réunion par événement (verrou).
- Les tâches d'un compte rendu sont **proposées** dans l'Assistant, jamais créées directement ; Claude lit le mémo sans outil.
- Le texte des notes ne part que vers le service d'empreintes du NAS ; jamais vers un service extérieur.

## Limites

- Là où pgvector est installé (NAS, CI), un index HNSW (migration 0031) donne les 200 morceaux les plus proches de la question, regroupés ensuite par note. Il ne couvre que les vecteurs de 384 dimensions (multilingual-e5-small) ; ailleurs (PostgreSQL embarqué du poste de dev, autre modèle), la recherche compare tous les morceaux, avec le même résultat.
- Les blocs de Notion sans équivalent (images, fichiers, sous-pages, bases) ne sont pas importés : ils restent dans Notion, et l'essai les compte.
