# `src/domains/crm` — module CRM perso/pro (lot 3)

Les personnes et organisations de la vie d'Alex : les contacts de l'iPhone, synchronisés dans les deux sens, plus ce qui n'appartient qu'au CRM (relations, échanges, relances, idées cadeaux). Cahier des charges : [docs/cahier-des-charges/crm.md](../../../docs/cahier-des-charges/crm.md). Décision : [ADR 0023](../../../docs/decisions/0023-contacts-deux-sens.md).

TypeScript pur comme tout le cœur (ADR 0002). Le module parle à iCloud à travers une interface (`ContactsRemote`, `remote.ts`) ; l'adaptateur CardDAV est dans `src/connectors/carddav/remote.ts` (bibliothèque tsdav), le connecteur dans `src/connectors/icloud-carddav.ts`, le branchement dans `src/connectors/contacts-accounts.ts`.

## Fichiers

| Fichier            | Rôle                                                                                                                                                                                    | Pur ? |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----- |
| `vcard.ts`         | vCard 3.0/4.0 : lecture, réécriture des SEULS champs gérés (N, FN, ORG, TITLE, EMAIL, TEL, BDAY, NOTE) en gardant le reste intact, création, empreinte (`contactFingerprint`)           | oui   |
| `format.ts`        | Nom affiché, comparaison de noms sans accents, prochain anniversaire et âge, date de relance, types de relations et d'échanges                                                          | oui   |
| `remote.ts`        | Interface `ContactsRemote` (lister les carnets et les fiches, lire, créer, modifier, supprimer avec ETag) et erreur d'identifiants                                                      | oui   |
| `address-books.ts` | Carnets : liste, réglages (synchronisé, carnet des nouvelles fiches), suivi de la liste du serveur                                                                                      | non   |
| `people.ts`        | Personnes : lecture et filtres, fiche reçue d'iCloud (`applyRemoteCard`), création, modification, suppression, mise en boîte d'envoi ; schémas d'entrée                                 | non   |
| `organizations.ts` | Organisations (une par nom, sans casse ni accents), adhésion `member_of` tenue d'après le champ ORG                                                                                     | non   |
| `sync.ts`          | Lecture d'iCloud par comparaison des ETag ; envoi de la boîte d'envoi avec `If-Match` / `If-None-Match`, conflits (iCloud gagne), réponses perdues, essais                              | non   |
| `outbox.ts`        | Envois en attente, en conflit ou en échec ; « Réessayer »                                                                                                                               | non   |
| `interactions.ts`  | Échanges : notes d'Alex, échanges automatiques (mails, rendez-vous), dernière interaction                                                                                               | non   |
| `relationships.ts` | Relations entre deux personnes (paire non ordonnée, un seul lien par paire)                                                                                                             | non   |
| `dedupe.ts`        | Doublons : adresses normalisées (casse, `+étiquette`, points Gmail), numéros au format international (+32 par défaut), noms proches ; indices, paires, comparaison et fusion des champs | oui   |
| `merge.ts`         | Doublons à examiner, « ignorer » et « reporter », fusion avec accord (une transaction), annulation, historique des fusions et de la fiche, projets reliés                               | non   |
| `messages.ts`      | « Prendre des nouvelles » : message proposé par Claude Sonnet (prénom, relation, contexte, occasion, âge, jours depuis le dernier échange ; rien d'autre)                               | non   |

## Tables (migration 0014)

| Table                     | Contenu                                                                                                                                                                                                         |
| ------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `crm_address_books`       | Carnets d'iCloud : adresse, nom, synchronisé, modifiable, carnet des nouvelles fiches                                                                                                                           |
| `crm_people`              | Une personne par élément `person` : champs synchronisés (noms, organisation, fonction, adresses, numéros, anniversaire, note), champs du CRM, vCard brute, adresse et ETag chez iCloud, état de synchronisation |
| `crm_emails`              | Adresses en minuscules, pour relier mails et rendez-vous aux personnes                                                                                                                                          |
| `crm_organizations`       | Une organisation par élément `organization` : nom de comparaison unique, site, domaine de messagerie                                                                                                            |
| `crm_relationships`       | Relation typée entre deux personnes (famille, partenaire, ami, collègue, client, autre) et sa précision                                                                                                         |
| `crm_interactions`        | Échanges : mail reçu ou envoyé, rendez-vous, appel, message, note ; date, élément source, note d'Alex                                                                                                           |
| `crm_duplicate_decisions` | Paire écartée (« ignorée ») ou reportée jusqu'à une date ; une ligne par paire, dans l'ordre des identifiants (migration `202612201029_contacts_fusion`)                                                        |
| `crm_merges`              | Une fusion : fiche gardée, fiche fondue, état d'avant des deux, lignes déplacées ou copiées, suppression iCloud demandée, annulation                                                                            |
| `crm_contact_outbox`      | Opérations à envoyer à iCloud (création, modification, suppression), une en attente par personne ; essais, conflit, échec                                                                                       |

## Événements

- **Émis** : `crm.contact_change_queued`, `crm.contact_change_pushed`, `crm.contact_change_conflicted`, `crm.contact_change_failed` (opération et raison, jamais le contenu), `crm.interaction_recorded` (type d'échange), `crm.duplicate_decided` (ignorée, reportée, remise), `crm.person_merged` (suppression iCloud demandée ou non, nombres de lignes déplacées), `crm.merge_undone`, plus `item.*` et `link.*` du socle.
- **Écoutés** : aucun. Les règles « Historique des échanges », « Préparation de rendez-vous », « Relances CRM » et « Anniversaire → cadeau » (`src/automations/crm-history.ts`, `crm-reminders.ts`) lisent le CRM, les mails et l'agenda par leurs fonctions publiques.

## Parcours d'une modification

1. Alex modifie une personne dans SYLAS → `updatePerson` : les champs du CRM sont écrits ; un champ synchronisé réécrit la vCard (`patchVCard`), passe la personne en `pending_update` et met l'opération en boîte d'envoi.
2. Le worker (étape `push` du connecteur, 30 secondes) → `pushContactOutbox` : `PUT` avec `If-Match: <ETag>`. 412 → relecture : déjà à jour (réponse perdue) = fait ; sinon la fiche d'iCloud est gardée, notification « Contacts : changement non appliqué ».
3. La lecture suivante (15 minutes) voit le nouvel ETag et ne relit que ce qui a changé.

## Limites

- Photos, adresses postales, dates personnalisées : non affichées, gardées intactes.
- Les groupes iCloud sont ignorés.
- La wishlist d'une personne (Anniversaire → cadeau) arrivera avec l'Inventaire (lot 8).

## Fusion de doublons (plan unique, étape 35)

- **Rien sans accord.** Les doublons sont des indices, jamais une décision : la fusion demande un clic et une confirmation. Supprimer la carte en double d'iCloud est un **second accord**, une case décochée par défaut.
- **Une seule transaction.** `mergePeople` verrouille les deux fiches dans l'ordre des identifiants, déplace échanges, relations, prêts, financements, attentes Slack et messages partagés, **copie** les liens (sauf `member_of`, recalculé d'après l'organisation), réécrit la fiche gardée (qui part vers iCloud par la boîte d'envoi), archive l'autre avec `merged_into`. Une coupure en cours ne laisse rien à moitié ; relancer la même fusion répond « déjà fait ».
- **La carte en double ne revient pas.** Tant qu'elle reste dans iCloud, la lecture la reconnaît par `merged_into` et ne met à jour que sa vCard et son ETag.
- **ETag.** Une suppression refusée parce que la carte a changé ailleurs suit la règle de toujours (iCloud gagne, notification) ; la fusion tient.
- **Annuler** remet chaque ligne à sa place d'après `crm_merges.moved`, rend à la fiche gardée son état d'avant et rouvre l'autre — et recrée sa carte si elle avait déjà été supprimée d'iCloud. Refusé si la fiche gardée a changé depuis : l'annulation écraserait ce changement.
- **Numéro partagé.** Deux noms différents sur un même numéro (un fixe de foyer) donnent l'indice « Numéro partagé », classé « À vérifier », jamais « Probable ».
- **Modules protégés.** Une fiche utilisée par Santé (soignant, rendez-vous) ne peut pas être fondue dans une autre ; le message ne dit pas pourquoi au-delà de « module protégé ».
