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

- Communication V7, étape 04A (21/12/2026) : l'annuaire. Grille de cartes par défaut (portrait, nom, fonction et organisation, deux étiquettes et +N, coordonnée principale, dernier échange ; aucune ligne vide), liste compacte au choix avec colonnes mémorisées ; recherche tolérante (accents, ordre des noms, numéros +32 / 0032 / 0, identifiants des plateformes) ; filtres combinables (projets réels, organisations, canaux, données manquantes, étiquettes, listes), filtres actifs et remise à zéro ; tris stables (nom, prénom, dernier échange, dernière rencontre confirmée, ajout récent, anniversaire), inconnus en fin de liste ; pagination stable ; favoris (bande de portraits, distincts de « importante ») ; « Personnaliser les cartes » ; menu d'actions par clic droit, « … », Maj+F10 ou appui long, sans ouvrir la fiche ; sélection multiple (Maj, Cmd/Ctrl), mail collectif en copie cachée préparé mais jamais envoyé ; listes manuelles et dynamiques (règle ET / OU, aperçu avant d'enregistrer) ; exports CSV UTF-8, Excel, vCard et PDF avec aperçu, sans notes privées ni idées de cadeaux, après une connexion récente, notés au journal d'audit. Fiche à trois vues (Basique, Relationnelle, Géographique) et neuf onglets, liste des voisins à gauche, retour sur la même carte. Organisations suivies (reliées à un projet), fiche d'organisation à sept onglets ; finances publiques jamais affichées sans identité légale vérifiée. — **Livré** (voir « Reste » de la note d'évolution).
- Communication V7, étape 06B (21/12/2026) : activité de la fiche (C6). « Dernière rencontre confirmée » (date, lieu, occasion, lien vers la preuve) ou « Aucune rencontre confirmée », séparée du « Dernier échange » ; chronologie de dix faits avant « Voir plus », triée par date du fait puis source ; « À venir » à part ; filtres type, période, projet ; un rendez-vous prévu, une invitation ou un numéro changé ne sont jamais des échanges ; doublons d'un même événement regroupés ; source archivée ou supprimée gardée sans lien. « Je l'ai croisé » : personne préremplie, date et heure modifiables, date approximative, lieu, rendez-vous, projet existant, motif écrit, note privée ; rencontre proche proposée avant un doublon ; un compte rendu commun corrigé une fois. Lecture de la rencontre depuis l'agenda (choix s'il y a plusieurs rendez-vous, autres invités jamais cochés d'office) et les messages directs comptés, sans rien marquer lu. — **Livré** (fiche ; Aujourd'hui et raccourci iPhone non faits).
- Communication V7, étape 04B (21/12/2026) : fiche flottante de 336 px (M8) depuis l'expéditeur et les destinataires d'un mail et la personne d'une conversation — portrait, poste et organisation, projet et relation, Appeler · Mail · Message · Rendez-vous, coordonnées, plateformes, dernier échange, prochain rendez-vous, trois échanges, tâches ouvertes, fichiers, « Voir la fiche complète » ; trouvée par identifiant, adresse exacte, numéro normalisé ou identité vérifiée, jamais par le nom ; homonymes : choix ; inconnu : ajout ; aucune note privée. Aperçu de la fiche : bande des conversations (directs puis groupes), « Derniers mails » sans doublon, « Appels avec … » (le journal d'appels n'est pas relevé). — **Livré** ; MSG5 reste à faire (étape 05).
- Communication V7, étape 09A (22/12/2026) : adresses et géographie (C9). Adresses postales dans la fiche (ADR de la vCard : domicile, travail, autre), synchronisées avec iCloud comme les mails ; « Ouvrir dans Google Maps » (texte de l'adresse seulement) ; vue Géographique (rangées et miniatures, filtres, carte et liste synchronisées pour les villes déjà connues) ; Contacts › Carte par pays puis ville, personnes distinctes par secteur, adresses sans lieu à part ; contacts d'une destination de Voyages ; ville dans l'annuaire. Aucun géocodage : une ville n'a un point que si SYLAS la connaît déjà (lieu de Voyages). — **Livré** (regroupement par zoom et géocodage non faits).
- Communication V7, étape 09B (23/12/2026) : Mon réseau et vue Relationnelle (C10). Toi au centre, cinq couronnes de proximité suggérées et explicables (« Pourquoi ici ? »), couronne choisie qui l'emporte (aperçu, confirmation, Annuler), cercles en zones avec importance par dimension, liens validés lus dans les deux sens, filtres, légende, liste textuelle ; vue Relationnelle d'une fiche centrée sur la personne, toi identifiable, degré suivant sur demande, mentions à rattacher. Suggestion retenue chaque nuit (zone de stabilité). — **Livré** (mode Organiser, questions concrètes et portraits non faits).

## Données et connecteurs

Contacts iCloud (CardDAV, deux sens, [runbook](../runbooks/brancher-les-contacts-icloud.md)) ; mails et agenda, lus par leurs fonctions publiques.

## Automatisations

| Automatisation             | Déclencheur → résultat                                                                                                                    | Lot | État                                                 |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- | --- | ---------------------------------------------------- |
| Historique des échanges    | Toutes les 15 minutes → mails et rendez-vous reliés aux personnes par leurs adresses                                                      | 3   | Livré                                                |
| Préparation de rendez-vous | 45 à 75 minutes avant un rendez-vous avec une personne du CRM → notification qui ouvre sa fiche (qui elle est, derniers échanges, tâches) | 3   | Livré                                                |
| Relances CRM               | Anniversaire du jour, ou personne suivie sans nouvelles depuis son délai → notification ; le message se propose sur la fiche              | 3   | Livré                                                |
| Proximité du réseau        | Chaque nuit → la couronne suggérée de chaque personne est retenue (zone de stabilité) ; une couronne choisie par Alex n'est pas touchée   | V7  | Livré                                                |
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

- **Tables** (migration 0014) : `crm_address_books`, `crm_people`, `crm_emails`, `crm_organizations`, `crm_relationships`, `crm_interactions`, `crm_contact_outbox` ; `crm_duplicate_decisions`, `crm_merges` et la colonne `crm_people.merged_into` (migration `202612201029_contacts_fusion`) ; `crm_relation_types`, `crm_person_roles`, `crm_links`, `crm_mentions`, `crm_identities`, `crm_affiliations`, `crm_organization_projects`, `crm_organization_links` (migration `202612210811_identites_contacts`) ; `crm_people.favorite_at`, `crm_directory_settings`, `crm_lists`, `crm_list_members` (migration `202612211243_annuaire_contacts`).
- **Événements émis** : `crm.contact_change_queued`, `crm.contact_change_pushed`, `crm.contact_change_conflicted`, `crm.contact_change_failed`, `crm.interaction_recorded`, `crm.duplicate_decided`, `crm.person_merged`, `crm.merge_undone`, `crm.identity_changed`, `crm.directory_changed`, `crm.exported`, `crm.network_changed`, plus `item.*`, `link.*` du socle et `connector.sync_*`.
- **Événements écoutés** : aucun ; les règles tournent à heure fixe ou à intervalle.
- **Écrans** : `/contacts` (annuaire : grille ou liste, recherche, filtres, tris, favoris, listes, sélection, nouvelle personne, lien vers les doublons), `/contacts/exporter` (aperçu puis fichier), `/contacts/doublons` (à examiner, comparaison, fusions récentes), `/contacts/carte` (carte des contacts par pays et ville), `/contacts/reseau` (Mon réseau), `/contacts/[id]` (trois vues, onglets Aperçu, Activité, Échanges, Agenda, Organisations, Notes, Tâches, Fichiers, Détails ; voisins de l'annuaire), `/contacts/organisations` (suivies, toutes), `/contacts/organisations/[id]` (sept onglets), Réglages › Contacts, widget « Anniversaires » du cockpit, « Fiche CRM » sur la fiche d'un mail.
- **Routes** : `/api/people` et `/api/people/[id]` (+ `/interactions`, `/relationships`, `/message`), `/api/interactions/[id]`, `/api/relationships/[id]`, `/api/organizations` et `/[id]`, `/api/contacts/connect`, `/api/address-books/[id]`, `/api/contacts/outbox/[id]/retry`, `/api/contacts/doublons`, `/api/contacts/fusions` et `/api/contacts/fusions/[id]/annuler` ; `/api/contacts/favoris`, `/api/contacts/annuaire`, `/api/contacts/listes` (+ `/membres`, `/apercu`, `/[id]`), `/api/contacts/export`, `/api/organizations/[id]/projets`.
- **Connecteurs** : `src/connectors/icloud-carddav.ts` (+ `carddav/`), `src/connectors/contacts-accounts.ts`.
- **Tests** : `tests/unit/crm.test.ts` (vCard, formats), `tests/integration/crm.integration.ts` (faux CardDAV), `tests/integration/carddav.integration.ts` (vrai Radicale), `tests/unit/contacts-dedupe-35.test.ts` et `tests/integration/contacts-merge.integration.ts` (doublons, fusion), parcours E2E « contacts » et « plan 35 » ; `tests/unit/contacts-annuaire.test.ts`, `tests/integration/contacts-annuaire.integration.ts`, `tests/e2e/v7-annuaire.spec.ts` ; `tests/unit/crm-geographie.test.ts`, `tests/integration/contacts-geographie.integration.ts`, `tests/e2e/v7-carte.spec.ts` ; `tests/unit/crm-reseau.test.ts`, `tests/integration/contacts-reseau.integration.ts`, `tests/e2e/v7-reseau.spec.ts`.
- **Recette** : [VERIFICATION-03.md](../recette/VERIFICATION-03.md).
