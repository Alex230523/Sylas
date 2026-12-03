# Lot 03 — CRM, santé, documents

- **Branche** : `lot-03-crm-sante-documents` (partie de `main` après la fusion du lot 02)
- **Livré le** : 3 décembre 2026, pour recette
- **Modules** : CRM perso/pro (difficulté 3/5, urgence 4/5), Santé (2/5, 3/5), Documents et admin (2/5, 3/5)
- **Plan directeur** : « CRM : personnes et organisations, historique automatique des échanges, rappels, champs libres. Santé : compléments et médicaments (rappels, bouton pris, stock), problèmes de santé, rendez-vous, vaccins, documents médicaux, chiffrés. Documents : Paperless-ngx, OCR, classement, expirations, pièces jointes et scans iPhone. »
- **Choix d'Alex au démarrage** : contacts iCloud **dans les deux sens** (comme l'agenda : ajout, modification, suppression, toujours sur son action, iCloud gagne en cas de conflit) ; liste de courses **dans SYLAS seulement** (pas dans Rappels d'Apple).

## Périmètre livré

| Fonction                                                                                              | Où dans le code                                                                                                            | Où dans l'interface                                          |
| ----------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| Contacts iCloud dans les deux sens (CardDAV, ETag, boîte d'envoi, conflits)                           | `src/connectors/icloud-carddav.ts`, `carddav/`, `contacts-accounts.ts`, `src/domains/crm/vcard.ts`, `sync.ts`, `outbox.ts` | Réglages › Contacts                                          |
| Personnes et organisations, relations, champs du CRM, filtres et vues                                 | `src/domains/crm/people.ts`, `organizations.ts`, `relationships.ts`, `format.ts`                                           | `/contacts`, `/contacts/[id]`, `/contacts/organisations`     |
| Historique des échanges (mails, rendez-vous, notes d'Alex)                                            | `src/domains/crm/interactions.ts`, `src/automations/crm-history.ts`                                                        | Fiche d'une personne                                         |
| Relances, anniversaire → cadeau, préparation de rendez-vous                                           | `src/automations/crm-reminders.ts`                                                                                         | Notifications, tâches, fiche « rendez-vous »                 |
| Message proposé pour prendre des nouvelles (Claude Sonnet)                                            | `src/domains/crm/messages.ts`, `src/ai/prompts/crm-message.ts`                                                             | Fiche d'une personne                                         |
| Santé : traitements, prises, stock, problèmes, soignants, rendez-vous, vaccins (chiffrés)             | `src/domains/health/*`                                                                                                     | `/sante` (zone protégée), `/sante/prises`                    |
| Rappels de prise sans nom, stock bas, rappels de vaccin                                               | `src/automations/health-reminders.ts`                                                                                      | Notifications, tâches, liste de courses                      |
| Liste de courses                                                                                      | `src/domains/health/shopping.ts`                                                                                           | `/courses`, cockpit                                          |
| Coffre chiffré des documents                                                                          | `src/domains/documents/documents.ts`, `secure.ts`, `src/lib/crypto/field-encryption.ts` (`encryptBytes`)                   | `/documents`, `/documents/[id]`                              |
| Paperless-ngx (lecture des fiches, envoi des fichiers, suivi des tâches)                              | `src/connectors/paperless.ts`, `paperless/api.ts`, `documents-accounts.ts`, `src/domains/documents/paperless.ts`           | Réglages › Documents, `https://<domaine>:8010`               |
| Pièces jointes de mails et Raccourci « Range ce ticket »                                              | `src/domains/documents/imports.ts`, `gmail.ts` / `outlook.ts` (`push`), `/api/capture/document`                            | « Ranger » sur la fiche d'un mail, Réglages › Raccourcis iOS |
| Documents qui expirent                                                                                | `src/automations/document-reminders.ts`                                                                                    | Tâches, `/documents?expire=1`, cockpit                       |
| Fiche CRM de l'expéditeur d'un mail, « Ajouter aux contacts »                                         | `src/app/(owner)/mails/[id]/page.tsx`, `src/components/crm/sender-contact.tsx`                                             | Fiche d'un mail                                              |
| Cockpit et briefing : prises du jour sans nom, anniversaires, à renouveler, courses                   | `src/app/(owner)/page.tsx`, `src/domains/assistant/briefings.ts` (`morningAppendix`)                                       | `/`                                                          |
| Déploiement de Paperless : profil `documents`, base à part, Caddy `:8010`, sauvegarde et restauration | `deploy/compose.yaml`, `deploy/paperless/init-db.sh`, `deploy/backup/*`                                                    | —                                                            |

## Décisions prises dans ce lot

- [ADR 0023](../decisions/0023-contacts-deux-sens.md) — Contacts iCloud dans les deux sens, vCard gardée brute, données du CRM jamais envoyées à iCloud.
- [ADR 0024](../decisions/0024-sante-chiffree.md) — Santé : tout chiffré avec un contexte par champ, titres génériques, connexion récente pour le dossier, « C'est pris » sans nom, rien chez Claude.
- [ADR 0025](../decisions/0025-documents-coffre-et-paperless.md) — Documents : coffre chiffré dans PostgreSQL pour l'identité et la santé, Paperless-ngx pour le reste, file d'import, type de fichier vérifié sur ses octets.
- Les jetons des Raccourcis ([ADR 0015](../decisions/0015-jetons-de-capture.md)) gagnent la portée « documents » (déposer seulement).
- L'outil de recherche de l'assistant écarte les éléments de santé ; le briefing du matin reçoit des lignes ajoutées par SYLAS après Claude (heures de prise, anniversaires, documents à renouveler).

## Modèle de données

- **0014_crm** : `crm_address_books`, `crm_people` (vCard brute, ETag, état de synchronisation, champs du CRM), `crm_emails`, `crm_organizations`, `crm_relationships`, `crm_interactions`, `crm_contact_outbox`.
- **0015_health** : `health_treatments` (nom et consignes chiffrés, posologie, stock, marqueur d'épisode de stock bas), `health_intakes`, `health_conditions`, `health_practitioners`, `health_appointments`, `health_vaccines`, `shopping_list_items`.
- **0016_documents** : `documents`, `document_files` (contenu chiffré), `document_imports` ; portée « documents » ajoutée aux jetons de capture.
- Nouvelle relation `member_of` (« Membre de »). Nouveaux événements : `crm.*`, `health.intake_recorded`, `shopping.list_changed`, `document.import_*` ; nouvelles actions d'audit : `crm.*`, `health.record_viewed`, `health.record_deleted`, `documents.*`.

Détail par table : [ARCHITECTURE.md](../ARCHITECTURE.md#modèle-de-données-lot-03) et les README de [src/domains/crm](../../src/domains/crm/README.md), [src/domains/health](../../src/domains/health/README.md), [src/domains/documents](../../src/domains/documents/README.md).

## Mise à jour sur le NAS

Dans le dossier `deploy/` du NAS, après la fusion et `git pull` :

1. Les deux nouveaux secrets de Paperless (à créer **avant** de démarrer : Docker Compose refuse un secret dont le fichier manque) :
   ```bash
   openssl rand -base64 32 | tr -d '/+=\n' > secrets/paperless_db_password
   openssl rand -base64 48 | tr -d '/+=\n' > secrets/paperless_secret_key
   chmod 644 secrets/paperless_db_password secrets/paperless_secret_key
   ```
   Les copier dans Bitwarden (élément « SYLAS — Paperless »). Une installation neuve les reçoit de `generate-keys`.
2. `docker compose build` (images du lot 3).
3. Ajouter à `.env` le bloc « Lot 3 » de `.env.example` : `PAPERLESS_*` (les valeurs par défaut conviennent) et la ligne `COMPOSE_PROFILES=documents`, à décommenter une fois Paperless installé.
4. `docker compose up -d` (migrations 0014 à 0016), puis Paperless : `docker compose --profile documents up -d` ([runbook](../runbooks/installer-paperless.md)).
5. Brancher les contacts iCloud ([runbook](../runbooks/brancher-les-contacts-icloud.md)) et Paperless (Réglages › Documents).

## Ce qui n'est volontairement pas dans ce lot

- **Mesures d'Apple Santé** (poids, tension, sommeil) : avec le Sport (lot 5, Health Auto Export).
- **Wishlist** des personnes pour « Anniversaire → cadeau » : avec l'Inventaire (lot 8) ; la tâche reprend aujourd'hui les idées cadeaux de la fiche.
- **Rapprochement facture ↔ transaction** : Finances (lot 4).
- **Outils CRM de l'assistant** (« quand ai-je parlé à Marie ? ») : changer le prompt de l'assistant demande sa propre évaluation ; la recherche ⌘K et la fiche couvrent le besoin.
- **Liste de courses partagée** avec la famille : SYLAS n'a qu'un utilisateur ; la liste se transmet comme Alex le veut.

## Limites connues

- Contacts : les photos, adresses postales et champs que SYLAS ne montre pas ne s'éditent que sur l'iPhone (ils restent intacts) ; les groupes iCloud sont ignorés.
- Santé : rien n'est cherchable dans le contenu chiffré ; « Retirer » archive (contenu chiffré conservé) en attendant une purge générale.
- Documents : la recherche dans le texte des documents (OCR) se fait dans Paperless ; le titre d'un document de santé n'est jamais cherché. Les fichiers de Paperless sont en clair sur le volume du NAS (chiffré) et dans les sauvegardes restic (chiffrées).
- Le coffre garde des fichiers de 20 Mo au plus ; un fichier effacé reste dans les sauvegardes déjà faites jusqu'à leur expiration.
- Paperless doit être en version 3.0 ou plus récente (API v10) ; SYLAS le dit au branchement.

## Recette

Liste complète : [VERIFICATION-03.md](../recette/VERIFICATION-03.md).
