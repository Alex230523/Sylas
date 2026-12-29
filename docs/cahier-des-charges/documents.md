# Documents et admin

| Lot | Difficulté | Urgence | État                       | Identifiant |
| --- | ---------- | ------- | -------------------------- | ----------- |
| 3   | 2/5        | 3/5     | Livré, en recette (lot 03) | `documents` |

Papiers d'identité et documents de santé dans le coffre chiffré de SYLAS ; factures, contrats, garanties et administratif rangés seuls par Paperless-ngx.

## Fonctionnalités

- OCR et classement automatique. — **Livré** par Paperless-ngx sur le NAS (profil « documents », [runbook](../runbooks/installer-paperless.md)) ; SYLAS lit ses fiches toutes les 15 minutes.
- Coffre chiffré pour les papiers sensibles. — **Livré** ([ADR 0025](../decisions/0025-documents-coffre-et-paperless.md)) : PDF ou photo (20 Mo au plus), ouverture après une connexion récente, notée à l'audit.
- Dates d'expiration (contrats, garanties, papiers). — **Livré** : date d'expiration et délai de rappel par document, vue « À renouveler », tâche « Renouveler ».
- Pièces jointes des mails et scans iPhone. — **Livré** : « Ranger » sur la fiche d'un mail ; Raccourci iOS « Range ce ticket ».
- Déposer un PDF et le faire lire par Claude (demande du 17/12/2026). — **Livré** ([ADR 0052](../decisions/0052-documents-lus-par-claude.md)) : zone « Déposer » (`/deposer`, glisser-déposer) ; le texte du PDF, extrait sur place et masqué, part chez Claude sans outil ; résumé et faits chiffrés sur la fiche (« Lu par SYLAS ») ; date et échéance lues appliquées d'un clic ; tâches proposées ; l'assistant s'en sert pour répondre et rend le lien du fichier. Jamais pour les papiers d'identité ni la santé ; une photo ou un scan n'est pas envoyé.
- Lecture poussée et rangement (demande du 29/12/2026). — **Livré** ([ADR 0052, mise à jour](../decisions/0052-documents-lus-par-claude.md), [note](../evolutions/2026-12-29-e-documents-rangement.md)) : un document se range par **projet** puis par **sous-dossier** (un nom court, proposé à la saisie parmi ceux qui existent) ; la liste montre l'arborescence, repliable, avec « Sans projet » et « Sans sous-dossier ». Claude propose la catégorie, le projet et le sous-dossier, et relève les personnes citées ; Alex applique d'un clic (« Ranger ici », « Ajouter aux contacts ») ; rien n'est écrit sans lui. L'assistant retrouve un document par son rangement et dit où il est.
- Fiche de couverture d'un contrat (mutuelle, assurance ; plan unique 37). — **Livré** ([ADR 0055](../decisions/0055-couvertures-lues-sur-place.md)) : depuis un PDF du coffre, « Lire le contrat sur place » (sans IA ni envoi) propose organisme, numéro, période, garanties, exclusions, justificatifs, procédure et délais, chacun avec sa page et sa ligne, relisibles dans la zone protégée. Ce qui manque, se contredit ou ne se lit pas est « à vérifier ». Alex vérifie, corrige ou saisit ; une relecture garde ce qu'il a vérifié. Saisie à la main pour une photo, un document de Paperless ou un papier d'identité. Avenant reconnu et rattaché au contrat de même numéro (ses lignes remplacent celles du contrat) ; même fichier ou même contrat déposé deux fois signalé. Aucune échéance tant que la fin n'est pas vérifiée.
- Assurance de l'employeur et remboursements (plan unique 38). — **Livré** : au dépôt d'un contrat de travail, la mention d'une assurance collective et l'annexe citée sont relevées sur place (une proposition, rien d'autre) ; la couverture naît « à confirmer » et ne s'active qu'avec des garanties vérifiées (annexe reliée ou saisie), jamais sur la seule mention ; un nouveau contrat remplace l'ancien avec l'accord d'Alex. Demandes de remboursement suivies (à préparer, envoyé, complément demandé, remboursé, refusé), justificatifs à cocher, rappel calculé à partir du fait et de la clause vérifiée, en tâche au titre neutre ; échéance inconnue dite, rappel annulable ; rien n'est envoyé.

## Données et connecteurs

Paperless-ngx (connecteur `paperless`, API v10), pièces jointes (téléchargées par le connecteur du compte mail), photos d'un Raccourci (jeton de portée « documents »).

## Automatisations

| Automatisation          | Déclencheur → résultat                                                                                                   | Lot | État                           |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------ | --- | ------------------------------ |
| Documents qui expirent  | Chaque matin → tâche « Renouveler » quand le délai de rappel d'un document arrive (sans titre pour un document de santé) | 3   | Livré                          |
| Facture → rapprochement | Facture reçue → rangée dans Paperless, liée à sa transaction ; si c'est un objet, garantie ajoutée à l'inventaire        | 4   | À venir (Finances, Inventaire) |

## Éléments

Types inscrits dans la table `items` (catalogue `src/lib/items/kinds.ts`) : `document` (Document) ; un document de santé s'appelle « Document médical ».

## Liens avec les autres modules

Mails (pièces jointes, document relié à son mail), Santé (documents médicaux), Tâches (renouveler), Cockpit (à renouveler), Finances (lot 4), Inventaire (lot 8), Voyages (lot 6).

## Notes

Un papier d'identité ou un document de santé ne va jamais dans Paperless (contrainte en base) ; sans Paperless branché, tout va au coffre. Le type d'un fichier est vérifié sur ses octets, jamais d'après ce qu'annonce le navigateur ou le mail. Les métadonnées d'un document Paperless se changent dans Paperless ; SYLAS garde la catégorie, l'expiration, le rappel, le contexte et les liens.

## Points ouverts

- Recherche dans le contenu (OCR) : dans Paperless ; SYLAS cherche dans les titres, correspondants et étiquettes, et l'assistant dans ce que Claude a lu des PDF du coffre.
- Lecture d'un scan (photo, PDF sans texte) : pas d'OCR local pour l'instant.
- Rapprochement facture ↔ transaction : lot 4.

## Contrat du module

Détail technique : [src/domains/documents/README.md](../../src/domains/documents/README.md).

- **Tables** (migration 0016) : `documents`, `document_files`, `document_imports` ; portée « documents » des jetons de capture. Migration 0045 : `documents.read_status`, `document_insights` (résumé et faits chiffrés, dates suggérées). Migration `202612201237_couvertures` : `document_coverages` (fiche de couverture chiffrée, nature, état de lecture, avenant rattaché). Migration `202612201344_assurance_employeur` : origine, activation et annexe d'une couverture ; `coverage_hints` (contrat de travail relevé au dépôt) et `coverage_claims` (demandes de remboursement).
- **Événements émis** : `document.import_queued`, `document.import_completed`, `document.import_failed`, `document.read`, `document.coverage_changed` (verbe et nombre de champs à vérifier), `document.coverage_hint` (état et nombre d'annexes citées), `document.claim_changed` (verbe, état, rappel ou non), plus `item.*`, `link.*` du socle et `connector.sync_*`.
- **Événements écoutés** : aucun.
- **Écrans** : `/documents` (liste, filtres, à ranger, coffre), `/documents/[id]` (blocs « Lu par SYLAS » et « Couverture »), `/documents/[id]/couverture` (+ `/page/[n]`), `/documents/couvertures`, `/deposer`, Réglages › Documents, « Ranger » sur la fiche d'un mail et sur une pièce de conversation (12B, au coffre), `/recherche/fichiers`, widget « À ne pas oublier » du cockpit.
- **Routes** : `/api/documents/coffre`, `/api/documents/[id]` (+ `/fichier`, `/lire`, `/couverture` et `/couverture/lire|champs|verifier|avenant|nature|echeance|proposition|annexe|annexe-tache|activer|demandes`), `/api/remboursements/[id]` (+ `/etat`, `/justificatifs`, `/rappel`), `/api/deposer/document`, `/api/documents/imports` (+ `/[id]/retry`), `/api/documents/paperless`, `/api/capture/document`.
- **Connecteurs** : `src/connectors/paperless.ts` (+ `paperless/api.ts`), `src/connectors/documents-accounts.ts` ; téléchargement des pièces jointes dans `gmail.ts` et `outlook.ts`.
- **Déploiement** : profil Docker `documents` (`paperless`, `paperless-broker`, `paperless-db-init`), Caddy `:8010`, sauvegarde de la base et des fichiers de Paperless.
- **Tests** : `tests/unit/documents.test.ts`, `tests/unit/deposer.test.ts`, `tests/integration/documents.integration.ts` (faux Paperless), `tests/integration/drop.integration.ts` (faux Claude), `tests/unit/couverture-37.test.ts`, `tests/unit/assurance-employeur-38.test.ts`, `tests/integration/couvertures.integration.ts` et `tests/integration/assurance-employeur.integration.ts` (PDF fictifs écrits par `tests/support/fictive-pdf.ts`), parcours E2E « déposer », pièces jointes dans `tests/integration/mail.integration.ts`, parcours E2E « documents », sauvegarde, test de restauration, restauration réelle et retour en arrière de Paperless en CI.
- **Recette** : [VERIFICATION-03.md](../recette/VERIFICATION-03.md).
