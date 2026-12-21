# CRM perso/pro

| Lot | Difficulté | Urgence | État                       | Identifiant |
| --- | ---------- | ------- | -------------------------- | ----------- |
| 3   | 3/5        | 4/5     | Livré, en recette (lot 03) | `crm`       |

Les personnes et organisations de la vie d'Alex, avec l'historique automatique des échanges.

## Fonctionnalités

- Personnes et organisations, relations. — **Livré** : contacts iCloud dans les deux sens ([ADR 0023](../decisions/0023-contacts-deux-sens.md)), personnes « locales » sans iCloud, organisations tirées du champ « organisation », relations typées (famille, partenaire, ami, collègue, client, autre).
- Historique automatique des échanges (mails, rendez-vous), dernière interaction. — **Livré** : mails reçus et envoyés, rendez-vous (invités et personnes reliées), plus les notes d'Alex (appel, message, rencontre, note).
- Rappels (anniversaires, relances). — **Livré** pour les personnes suivies (importantes, avec un rythme de relance ou des idées cadeaux).
- Champs libres (idées cadeaux…). — **Livré** : étiquettes, « important », « prendre des nouvelles tous les N jours », idées cadeaux, champs libres, contexte.
- Filtres multicritères. — **Livré** : recherche (nom, organisation, adresse, numéro), vues Tous, Importants, À relancer, Anniversaires, Sans nouvelles, Récents ; filtres par étiquette et par contexte.
- Message proposé pour prendre des nouvelles (Claude, sur demande, depuis la fiche). — **Livré**.

- Lot 20 : le lien LinkedIn d'une personne, saisi sur sa fiche ou relu dans l'export « Relations » de LinkedIn (par adresse, puis par nom s'il est unique ; un lien déjà là n'est jamais remplacé ; aucune fiche créée). Propre au CRM, jamais envoyé à iCloud. — **Livré**.

- Plan unique 35 : doublons et fusion avec accord. Les doublons possibles se trouvent par adresse normalisée, numéro au format international et nom proche ; chacun se compare champ par champ, puis se fusionne, s'ignore ou se reporte de 30 jours. Rien n'est fusionné, ni supprimé d'iCloud, sans accord ; une fusion s'annule. La fiche montre ses cercles (Couple, Famille, Amis), ses projets et son historique. — **Livré**.

- Communication V7, étape 02 (21/12/2026) : le modèle des identités et des liens. Rôle d'une personne pour Alex projet par projet (projets existants seulement) ; liens orientés et datés entre personnes, lus dans les deux sens à partir d'un seul enregistrement (« Camille est la mère de Lou »), filiation sans boucle, suggestions qui attendent Alex ; mentions sans fiche rattachables plus tard ; 49 types de relation en neuf familles, types personnalisés ; identités sur 13 plateformes et résolution d'un correspondant par adresse, numéro ou identité (jamais par le nom) ; affiliations datées, anciens employeurs gardés ; organisations « suivies » = reliées à un projet. Rien ne part vers iCloud. — **Livré** (modèle, actions et tests ; écrans à l'étape 04).

## Données et connecteurs

Contacts iCloud (CardDAV, deux sens, [runbook](../runbooks/brancher-les-contacts-icloud.md)) ; mails et agenda, lus par leurs fonctions publiques.

## Automatisations

| Automatisation             | Déclencheur → résultat                                                                                                                    | Lot | État                                                 |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- | --- | ---------------------------------------------------- |
| Historique des échanges    | Toutes les 15 minutes → mails et rendez-vous reliés aux personnes par leurs adresses                                                      | 3   | Livré                                                |
| Préparation de rendez-vous | 45 à 75 minutes avant un rendez-vous avec une personne du CRM → notification qui ouvre sa fiche (qui elle est, derniers échanges, tâches) | 3   | Livré                                                |
| Relances CRM               | Anniversaire du jour, ou personne suivie sans nouvelles depuis son délai → notification ; le message se propose sur la fiche              | 3   | Livré                                                |
| Anniversaire → cadeau      | 3 semaines avant l'anniversaire d'une personne suivie → tâche « Cadeau pour … » avec ses idées cadeaux                                    | 3   | Livré (la wishlist viendra avec l'Inventaire, lot 8) |

## Éléments

Types inscrits dans la table `items` (catalogue `src/lib/items/kinds.ts`) : `person` (Personne), `organization` (Organisation). Relation `member_of` (« Membre de »).

## Liens avec les autres modules

Mails (fiche CRM de l'expéditeur, « Ajouter aux contacts »), Agenda (rendez-vous), Tâches (cadeau, tâches ouvertes avec la personne), Santé (soignants), Cockpit (anniversaires), Méga hub, Inventaire (wishlist, lot 8).

- Plan unique 03 : la fiche d'une personne montre ses rendez-vous (invitée ou reliée) et crée un rendez-vous relié à elle seule, rangé dans la casquette de son cercle — sans l'inviter ni envoyer d'invitation. Couple, Famille et Amis se gèrent ici, par leur cercle (un ancien lien /projets/couple y mène).

## Notes

Ce qui est propre au CRM (étiquettes, relances, idées cadeaux, relations, échanges) ne part jamais dans iCloud. Le message proposé ne transmet à Claude que le prénom, la relation, le contexte, l'occasion, l'âge et le nombre de jours depuis le dernier échange.

## Contrat du module

Détail technique : [src/domains/crm/README.md](../../src/domains/crm/README.md).

- **Tables** (migration 0014) : `crm_address_books`, `crm_people`, `crm_emails`, `crm_organizations`, `crm_relationships`, `crm_interactions`, `crm_contact_outbox` ; `crm_duplicate_decisions`, `crm_merges` et la colonne `crm_people.merged_into` (migration `202612201029_contacts_fusion`) ; `crm_relation_types`, `crm_person_roles`, `crm_links`, `crm_mentions`, `crm_identities`, `crm_affiliations`, `crm_organization_projects`, `crm_organization_links` (migration `202612210811_identites_contacts`).
- **Événements émis** : `crm.contact_change_queued`, `crm.contact_change_pushed`, `crm.contact_change_conflicted`, `crm.contact_change_failed`, `crm.interaction_recorded`, `crm.duplicate_decided`, `crm.person_merged`, `crm.merge_undone`, `crm.identity_changed`, plus `item.*`, `link.*` du socle et `connector.sync_*`.
- **Événements écoutés** : aucun ; les règles tournent à heure fixe ou à intervalle.
- **Écrans** : `/contacts` (vues, recherche, nouvelle personne, lien vers les doublons), `/contacts/doublons` (à examiner, comparaison, fusions récentes), `/contacts/[id]` (préparation, coordonnées, suivi et message, échanges, tâches, relations, liens, cercles et projets, historique), `/contacts/organisations`, `/contacts/organisations/[id]`, Réglages › Contacts, widget « Anniversaires » du cockpit, « Fiche CRM » sur la fiche d'un mail.
- **Routes** : `/api/people` et `/api/people/[id]` (+ `/interactions`, `/relationships`, `/message`), `/api/interactions/[id]`, `/api/relationships/[id]`, `/api/organizations` et `/[id]`, `/api/contacts/connect`, `/api/address-books/[id]`, `/api/contacts/outbox/[id]/retry`, `/api/contacts/doublons`, `/api/contacts/fusions` et `/api/contacts/fusions/[id]/annuler`.
- **Connecteurs** : `src/connectors/icloud-carddav.ts` (+ `carddav/`), `src/connectors/contacts-accounts.ts`.
- **Tests** : `tests/unit/crm.test.ts` (vCard, formats), `tests/integration/crm.integration.ts` (faux CardDAV), `tests/integration/carddav.integration.ts` (vrai Radicale), `tests/unit/contacts-dedupe-35.test.ts` et `tests/integration/contacts-merge.integration.ts` (doublons, fusion), parcours E2E « contacts » et « plan 35 ».
- **Recette** : [VERIFICATION-03.md](../recette/VERIFICATION-03.md).
