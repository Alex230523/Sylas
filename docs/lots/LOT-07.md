# Lot 07 — Notes et Homestead

- **Branche** : `lot-07-notes-homestead` (partie de `lot-06-memoire-de-vie` : la pull request se fusionne **après** celles des lots 04, 05 et 06)
- **Livré le** : 3 décembre 2026, pour recette
- **Modules** : Notes (difficulté 4/5, urgence 3/5), Homestead (difficulté 3/5, urgence 2/5)
- **Plan directeur** : « un éditeur à blocs où chaque note peut pointer vers n'importe quel élément de SYLAS » ; « le projet d'autonomie : lieux, systèmes, phases et budget ». Sources : bases Notion (Resources & Notes, citations, Rooms, Catégories élément, Plantes et arbre), agenda, Finances, alertes mail des sites immobiliers.
- **Choix d'Alex au démarrage** : un éditeur à **blocs type Notion** ; le mémo vocal **transcrit sur l'iPhone** ; la recherche par le sens par **un modèle local sur le NAS** ; importer Resources & Notes, les citations, la maison future (Rooms, Catégories) et les plantes.

## Périmètre livré

| Fonction                                                                                          | Où dans le code                                                                                                          | Où dans l'interface                       |
| ------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------- |
| Éditeur à blocs (titres, listes, cases, citations, code), « / » pour un bloc, enregistrement auto | `src/components/notes/note-editor.tsx`, `suggestion-popup.ts` ; document revalidé par `src/domains/notes/doc.ts`         | Notes, fiche d'une note                   |
| `[[mentions]]` vers tout élément, liens « Mentionne » et rétroliens                               | `syncMentions`, `backlinks`, `mentionCandidates` (`src/domains/notes/notes.ts`), `/api/notes/mentions`                   | Fiche d'une note                          |
| Catégories, recherche plein texte, notes épinglées                                                | `listNotes`, `noteCategories` (`notes.ts`)                                                                               | Notes, cockpit                            |
| Modèles fournis (réunion, lecture, projet, idée) et notes-modèles                                 | `src/domains/notes/format.ts`, `createNote` (`notes.ts`)                                                                 | Notes › Modèles                           |
| Note de réunion depuis l'agenda (une par événement)                                               | `meetingNote`, `meetingNotesFor` (`notes.ts`), `/api/notes/reunion`                                                      | Fiche d'un événement, fiche d'une note    |
| Mémo vocal dicté sur l'iPhone, compte rendu par Claude, tâches proposées                          | `src/domains/notes/memo.ts`, `/api/capture/note`, `src/ai/prompts/meeting-summary.ts`, règle « Compte rendu de réunion » | Raccourci, fiche d'une note, Assistant    |
| Recherche par le sens, locale (Text Embeddings Inference sur le NAS)                              | `src/domains/notes/semantic.ts`, `src/connectors/embeddings/tei.ts`, tâche « notes-embeddings » du worker                | Notes (« Par le sens »), Réglages › Notes |
| Citations et citation du jour                                                                     | `src/domains/notes/quotes.ts`                                                                                            | Notes › Citations, cockpit                |
| Espaces × zones (dont les quatre systèmes) × phases × budget, éléments à prévoir                  | `src/domains/homestead/spaces.ts`, `format.ts`                                                                           | Homestead, fiche d'un espace              |
| Dépenses d'Actual reliées à un espace                                                             | `spaceSpending`, `linkSpaceTransaction` (`spaces.ts`)                                                                    | Fiche d'un espace                         |
| Plantes et calendrier potager (une tâche par geste et par mois)                                   | `src/domains/homestead/plants.ts`, règle « Calendrier potager »                                                          | Homestead › Potager, Tâches, cockpit      |
| Terrains notés sur les critères, alertes mail lues par Claude sans outil                          | `src/domains/homestead/land.ts`, `src/ai/prompts/land-alert.ts`, règle « Annonces de terrain »                           | Homestead › Terrains, cockpit             |
| Dossier de transmission imprimable                                                                | `src/app/(owner)/homestead/dossier/page.tsx`                                                                             | Homestead › Dossier                       |
| Import Notion des notes, citations, espaces, éléments et plantes                                  | `src/connectors/notion/knowledge.ts`, `scripts/import-notion.ts`                                                         | `npm run import:notion` (runbook)         |

## Décisions prises dans ce lot

- [ADR 0032](../decisions/0032-notes-blocs-et-recherche-locale.md) — TipTap « headless » côté navigateur, document ProseMirror **revalidé par le serveur** (liste fermée de blocs, liens sûrs) ; mentions = liens `mentions` ; mémo transcrit sur l'iPhone, compte rendu par Claude Sonnet sans outil, tâches proposées ; recherche par le sens avec Text Embeddings Inference sur le NAS (profil `notes`, `multilingual-e5-small`), vecteurs en `real[]` comparés par `sylas_dot`.
- [ADR 0033](../decisions/0033-homestead.md) — Espaces croisés avec 14 zones fixes (dont eau, énergie, nourriture, déchets) ; dépenses lues dans Actual ; note des terrains calculée, jamais stockée ; alertes immobilières lues par Claude Haiku sans outil, seulement depuis les domaines choisis ; un rappel du potager par geste et par mois.
- Les jetons de capture gagnent une portée : `notes` (déposer un mémo, rien d'autre).

## Modèle de données

- **0022_notes** : `notes`, `note_chunks`, `quotes`, fonction `sylas_dot` ; les éléments `note` existants reçoivent leur ligne `notes`.
- **0023_homestead** : `homestead_spaces`, `homestead_elements`, `homestead_element_spaces`, `plants`, `garden_reminders`, `land_criteria`, `land_listings`, `land_extractions`.
- Nouveaux types d'éléments : `plant`, `land_listing`, `quote`.
- Nouveaux événements : `note.saved`, `note.memo_received`, `note.memo_summarized`, `import.notion_knowledge_completed`, `homestead.space_changed`, `homestead.garden_reminded`, `homestead.listing_added`, `homestead.listing_rated`, `homestead.alert_read`.
- Nouvelles actions d'audit : `notes.note_removed`, `notes.quote_removed`, `homestead.space_removed`, `homestead.element_removed`, `homestead.plant_removed`, `homestead.listing_removed`, `homestead.criteria_saved`.
- Trois règles au centre d'automatisations (39 au total) : « Compte rendu de réunion », « Annonces de terrain », « Calendrier potager ». Deux usages de l'IA : `compte-rendu` (Sonnet) et `terrains` (Haiku).
- Une tâche du worker : « notes-embeddings » (toutes les 2 minutes, si le service est configuré).

Détail par table : [ARCHITECTURE.md](../ARCHITECTURE.md#modèle-de-données-lot-07), [src/domains/notes/README.md](../../src/domains/notes/README.md), [src/domains/homestead/README.md](../../src/domains/homestead/README.md).

## Nouvelles dépendances

| Paquet                      | Version exacte | Pourquoi                                                                                                |
| --------------------------- | -------------- | ------------------------------------------------------------------------------------------------------- |
| `@tiptap/react`             | 3.34.0         | L'éditeur à blocs dans React (sans interface imposée : la barre et les listes sont aux couleurs du HUD) |
| `@tiptap/pm`                | 3.34.0         | ProseMirror, le moteur d'édition sous TipTap                                                            |
| `@tiptap/starter-kit`       | 3.34.0         | Les blocs de base : paragraphes, titres, listes, citation, code, séparateur, liens                      |
| `@tiptap/extension-list`    | 3.34.0         | Les listes de cases à cocher                                                                            |
| `@tiptap/extension-mention` | 3.34.0         | Les `[[mentions]]` d'éléments de SYLAS                                                                  |
| `@tiptap/suggestion`        | 3.34.0         | Les listes qui s'ouvrent sur « / » et « [[ »                                                            |
| `@tiptap/extensions`        | 3.34.0         | Le texte d'aide d'une note vide                                                                         |

Tous sous licence MIT, du même éditeur, à la même version (Dependabot les propose ensemble). Ils ne sont chargés que par la fiche d'une note. Le service d'empreintes est une image Docker (profil `notes`), version épinglée dans `deploy/compose.yaml`.

## Mise à jour sur le NAS

Dans le dossier `deploy/` du NAS, après la fusion (lots 04, 05 et 06 d'abord) et `git pull` :

1. `docker compose build` puis `docker compose up -d` (migrations 0022 et 0023).
2. La recherche par le sens : [recherche-par-le-sens.md](../runbooks/recherche-par-le-sens.md) (profil `notes`, `SYLAS_EMBEDDINGS_URL=http://embeddings`, ~1 Go de RAM).
3. Le mémo vocal : [raccourci-memo.md](../runbooks/raccourci-memo.md) (jeton « Notes », Raccourci « Mémo pour SYLAS »).
4. L'import Notion : [importer-depuis-notion.md](../runbooks/importer-depuis-notion.md#notes-citations-et-homestead-lot-7) (essai, puis `--appliquer`).
5. Homestead › Terrains : les critères (prix, surface) et les sites dont les alertes arrivent dans la boîte mail.

## Ce qui n'est volontairement pas dans ce lot

- **Images et pièces jointes dans une note** : Documents les range ; une note peut les mentionner.
- **Transcription sur le NAS (Whisper)** : l'iPhone le fait ; l'audio n'est jamais envoyé.
- **Lecture des pages d'annonce** au-delà de l'alerte : seuls les mails sont lus.
- **Carte des terrains** : la commune suffit pour trier.

## Limites connues

- La recherche par le sens compare tous les morceaux à chaque question (pas d'index) : très bien jusqu'à quelques milliers de notes ; au-delà, pgvector (déjà dans l'image de production) prendra le relais.
- Le service d'empreintes télécharge son modèle au premier démarrage (Internet nécessaire une fois).
- L'import Notion reprend le texte des blocs **sans mise en forme** (gras, couleurs) et laisse les images, fichiers et sous-pages dans Notion.
- Le compte rendu et la lecture des alertes demandent la clé Claude ; sans elle (ou plafond atteint), ils attendent le passage suivant. Le reste ne demande pas Claude.

## Recette

Liste complète : [VERIFICATION-07.md](../recette/VERIFICATION-07.md).
