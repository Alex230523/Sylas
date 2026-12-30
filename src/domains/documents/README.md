# `src/domains/documents` — module Documents et admin (lot 3)

Une fiche par document, qu'il soit dans le **coffre chiffré** de SYLAS (papiers d'identité, documents de santé) ou dans **Paperless-ngx** (factures, contrats, garanties, administratif), avec ce qui n'appartient qu'à SYLAS : catégorie, expiration et rappel, contexte, liens. Cahier des charges : [docs/cahier-des-charges/documents.md](../../../docs/cahier-des-charges/documents.md). Décision : [ADR 0025](../../../docs/decisions/0025-documents-coffre-et-paperless.md).

TypeScript pur comme tout le cœur (ADR 0002). Le module parle à Paperless à travers une interface (`PaperlessRemote`, `paperless.ts`) ; le client HTTP est `src/connectors/paperless/api.ts`, le connecteur `src/connectors/paperless.ts`, le branchement `src/connectors/documents-accounts.ts`. Les pièces jointes sont téléchargées par les connecteurs des comptes mail (`gmail.ts`, `outlook.ts`, étape `push`) avec `downloadMailAttachments`.

## Fichiers

| Fichier                   | Rôle                                                                                                                                                                                                                                                                                                 | Pur ? |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----- |
| `format.ts`               | Catégories (identité et santé : coffre seulement), type réel d'un fichier d'après ses octets, nom de fichier sûr, titre tiré d'un nom de fichier, taille, expiration, catégorie d'un type Paperless                                                                                                  | oui   |
| `secure.ts`               | Contextes de chiffrement (`DOCUMENT_CONTEXT`) des titres, noms et fichiers, du coffre et de la file d'import                                                                                                                                                                                         | oui   |
| `documents.ts`            | Fiches : liste et filtres, fiche, modification (ce qui appartient à SYLAS), coffre (ranger, lire, effacer), expirations, place prise                                                                                                                                                                 | non   |
| `paperless.ts`            | Interface `PaperlessRemote` ; document Paperless rangé ou mis à jour sans toucher à ce qui appartient à SYLAS ; documents supprimés ; connecteur actif                                                                                                                                               | non   |
| `pdf-text.ts`             | Texte d'un PDF, extrait sur place (`unpdf`, sans réseau, 60 pages au plus) ; `pdfPages` : page par page                                                                                                                                                                                              | non   |
| `reading.ts`              | Lecture par Claude ([ADR 0052](../../../docs/decisions/0052-documents-lus-par-claude.md)) : jamais l'identité ni la santé, PDF à texte seulement, sans outil ; résumé et faits chiffrés, dates suggérées, tâches proposées ; recherche pour l'assistant (déchiffrée en mémoire)                      | non   |
| `folders.ts`              | Sous-dossier d'un document (29/12/2026) : nom nettoyé (sans barre, 60 caractères), même dossier à la casse et aux accents près                                                                                                                                                                       | oui   |
| `people.ts`               | Personnes citées par un document lu : « Ajouter aux contacts » crée la fiche (ou retrouve celle qui porte cette adresse), la relie au document (« Concerne ») et s'en souvient ; la liste reste chiffrée avec la lecture                                                                             | non   |
| `coverage-extract.ts`     | Plan unique 37 : lecture d'un contrat de couverture sur place, à règles (organisme, numéro, période, garanties, exclusions, justificatifs, procédure, délais), chaque valeur avec sa page et sa ligne ; « à vérifier » si absent, contradictoire ou illisible ; avenant, doublon, avenants appliqués | oui   |
| `coverage.ts`             | Fiche de couverture : politique de lecture (saisie à la main sinon), lecture, vérifier, corriger, rattacher un avenant, nature, échéance vérifiée, texte d'une page ([ADR 0055](../../../docs/decisions/0055-couvertures-lues-sur-place.md))                                                         | non   |
| `employment-insurance.ts` | Plan unique 38 : contrat de travail reconnu, mention d'assurance collective et annexes citées (avec page et ligne) ; durée d'une clause de délai, date limite, rappel ; états d'une demande et passages permis ; libellés neutres                                                                    | oui   |
| `hints.ts`                | Au dépôt d'un PDF au coffre (`storeInVault`) : relève sur place un contrat de travail qui parle d'assurance, doublon de dépôt compris ; une proposition chiffrée                                                                                                                                     | non   |
| `employment.ts`           | Proposition acceptée ou écartée, tâche pour demander l'annexe, annexe reliée, activation (jamais sur la seule mention ; un nouveau contrat termine l'ancien avec accord)                                                                                                                             | non   |
| `claims.ts`               | Demandes de remboursement : ouverture sur garantie et délai vérifiés, états déclarés, justificatifs, rappel en tâche au titre neutre (annulable, recalculé selon l'état), suppression                                                                                                                | non   |
| `imports.ts`              | File d'import : « Ranger » une pièce jointe, dépôt d'un Raccourci, téléchargement (connecteur mail), rangement au coffre, envoi à Paperless et suivi de sa tâche, échecs, « Réessayer », ménage                                                                                                      | non   |

## Tables (migration 0016)

| Table              | Contenu                                                                                                                                                                                                             |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `documents`        | Une fiche par élément `document` : rangement, catégorie ; coffre : titre et nom de fichier chiffrés, type, taille ; Paperless : connecteur, identifiant, correspondant, type, étiquettes ; date, expiration, rappel |
| `document_files`   | Contenu chiffré d'un document du coffre (à part : une liste ne lit jamais les fichiers)                                                                                                                             |
| `document_imports` | Documents à ranger : source (pièce jointe, Raccourci), destination, catégorie, titre et nom chiffrés, fichier en attente chiffré, état (pending → ready → sent → done, ou failed), tâche Paperless, essais          |

La portée « documents » des jetons de capture (table `capture_tokens`) est ajoutée par la même migration.

Migration `202612201237_couvertures` : `document_coverages` (une fiche par document : nature contrat ou avenant, état de lecture, avenant rattaché à son contrat ; tout le reste — valeurs, pages, extraits, empreinte du fichier — dans un JSON chiffré `document:<id>:coverage`).

Migration `202612201344_assurance_employeur` : `document_coverages.origin` (document ou contrat de travail), `activation` (à confirmer, active, terminée), `annex_document_id` ; `coverage_hints` (proposition relevée au dépôt, JSON chiffré `document:<id>:coverage-hint`) ; `coverage_claims` (état, date limite, tâche de rappel, rappel annulé ; le reste chiffré `coverage-claim:<id>:data`).

Migration 0045 : `documents.read_status` (`done`, `unreadable`, `failed`) et `document_insights` (une ligne par document lu : résumé et faits chiffrés avec les contextes `document:<id>:summary` et `document:<id>:facts`, date et échéance suggérées, nombre de pages, version du prompt).

Migration `202612292115_documents_rangement` : `documents.folder` (sous-dossier dans le projet, propre à SYLAS) ; `document_insights.suggested_category`, `suggested_context_id`, `suggested_folder` (proposés, jamais appliqués d'office) et `people_enc` (personnes citées, JSON chiffré `document:<id>:people`).

## Événements

- **Émis** : `document.import_queued` (source, destination), `document.import_completed` (destination), `document.import_failed` (essais), `document.read` (nombre de faits et de tâches), `document.person_added` (créée ou déjà connue, jamais qui), `document.coverage_changed` (verbe et nombre de champs à vérifier), `document.coverage_hint`, `document.claim_changed` (jamais le fait ni la garantie), plus `item.*`, `link.*` du socle et `connector.sync_*`. L'audit note `documents.vault_uploaded`, `documents.vault_downloaded`, `documents.vault_deleted` (catégorie et taille, jamais un titre), `documents.read_by_ai` (catégorie et pages), `documents.coverage_analyzed` (catégorie, pages, illisible ou non), `documents.coverage_deleted`, `documents.coverage_activated` (source des garanties, nombre de couvertures remplacées), `documents.claim_deleted`, `documents.paperless_connected`, `documents.import_requested`, `documents.import_retried`.
- **Écoutés** : aucun. La règle « Documents qui expirent » est dans `src/automations/document-reminders.ts`.

## Parcours d'une pièce jointe

1. Fiche d'un mail → « Ranger » → `requestMailImport` : import `pending` (titre et nom chiffrés), destination choisie d'après la catégorie et Paperless branché.
2. Étape `push` du connecteur du compte mail (30 secondes) → `downloadMailAttachments` : fichier téléchargé, type vérifié sur ses octets, chiffré → `ready` ; vers le coffre : rangé aussitôt (`fileVaultImport`) → `done`.
3. Vers Paperless : étape `push` du connecteur Paperless → `pushPaperlessImports` : envoi → `sent` ; tâche de Paperless suivie jusqu'au document → fiche rangée avec la catégorie choisie, reliée au mail → `done` ; le fichier en attente est effacé.

## Limites

- 20 Mo par fichier ; PDF, JPEG, PNG, WebP, HEIC seulement.
- La recherche dans le texte (OCR) se fait dans Paperless.
- Claude ne lit que les PDF du coffre qui ont du texte ; un scan n'est pas lu.
- Paperless-ngx 3.0 ou plus récent (API v10).
