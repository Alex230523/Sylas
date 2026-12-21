# 2026-12-21 — F — Communication V7, étape 04 : l'annuaire, la fiche à trois vues, les organisations suivies, la fiche flottante

Étape 04 du chantier [Communication V7](../communication/README.md) : C3, C4, C7 (04A), puis M8 et C5 (04B), dans
la même pull request — la fiche flottante lit l'annuaire. MSG5 (menu et classement de Messages) n'est pas fait.

## Ce qui change pour Alex

- **Contacts** s'ouvre sur toutes les personnes en **grille** ; **Liste** au choix, colonnes et tri mémorisés.
- **Recherche** sans souci des accents, de l'ordre des noms ni de l'écriture d'un numéro (+32, 0032, 0).
- **Filtrer** : projets réels, organisations, canaux, données manquantes, étiquettes ; les filtres actifs se
  retirent un par un, « Réinitialiser les filtres » remet tout à zéro.
- **Favoris** (★, distincts de « importante ») dans une bande de portraits en haut.
- **Menu « … »** sur chaque personne (aussi clic droit, Maj+F10, appui long), sans ouvrir la fiche.
- **Sélection multiple** : mail collectif préparé en copie cachée (rien ne part de SYLAS), ajout à une liste,
  export de la sélection.
- **Listes** manuelles ou dynamiques (règle ET / OU, aperçu avant d'enregistrer). Supprimer une liste ne supprime
  aucun contact.
- **Exporter** : CSV, Excel, vCard ou PDF, avec un aperçu (format, nombre, colonnes, ce qui est exclu) ; une
  connexion récente est demandée.
- **Fiche** : Basique · Relationnelle · Géographique ; dans Basique, neuf onglets (Aperçu, Activité, Échanges,
  Agenda, Organisations, Notes, Tâches, Fichiers, Détails). À gauche, sur grand écran, les autres personnes de la
  recherche ; « Retour à l'annuaire » revient sur la même carte.
- **Organisations** : par défaut celles qui sont reliées à un projet (« Toutes » garde la liste complète) ; la
  page d'une organisation a sept onglets et se relie à un projet ; les finances publiques ne s'affichent pas tant
  que l'identité légale n'est pas vérifiée.

- **Fiche flottante** (04B) : un clic sur l'expéditeur ou un destinataire d'un mail, ou sur la personne d'une
  conversation, ouvre une fiche de 336 px au bord droit, par-dessus la lecture. Échap, la croix ou un clic à côté
  la ferment (ce clic ne déclenche rien d'autre) et le focus revient au nom. Une adresse que plusieurs fiches
  partagent demande laquelle ; une adresse inconnue propose d'ajouter la personne. Un nom seul ne relie jamais.
- **Fiche, Aperçu** : bande des conversations (directs puis groupes), « Derniers mails » sans doublon, « Messages
  notés » ; **Appeler** ouvre « Appels avec … », qui dit que le journal d'appels du téléphone n'est pas relevé,
  puis propose d'appeler, de copier le numéro ou de consigner l'appel.

## Technique

- Migration `202612211243_annuaire_contacts.sql` (additive) : `crm_people.favorite_at`, `crm_directory_settings`,
  `crm_lists`, `crm_list_members`.
- `src/domains/crm/directory.ts`, `directory-query.ts`, `catalog.ts`, `export.ts`, `organization-view.ts` ;
  actions `crm.favorite.set`, `crm.directory.settings`, `crm.list.*` ; routes `/api/contacts/{favoris,annuaire,
listes,export}`, `/api/organizations/[id]/projets`.
- Exports sans dépendance : ZIP et PDF écrits à la main (`zipStore`, `toPdf`), CRC par `node:zlib`.
- 04B : `src/domains/crm/person-card.ts` (`personCard`, lecture seule, par `resolveCorrespondent` puis
  `searchDirectory`), route `POST /api/contacts/carte` (POST pour qu'une adresse ou un numéro ne passe jamais dans
  une URL ni un journal d'accès), `threadsForPerson` (`src/domains/messages/threads.ts`), composants
  `crm/person-card.tsx` et `crm/phone-dialog.tsx`. Aucune migration, aucune écriture nouvelle.
- Tests : `contacts-annuaire.test.ts` (7), `contacts-annuaire.integration.ts` (16), `v7-annuaire.spec.ts` (9),
  `contacts-fiche-flottante.integration.ts` (5), `v7-fiche-flottante.spec.ts` (4).
  `lot-03` : l'organisation d'une fiche se cherche dans « Toutes », historique et cercles dans l'onglet Détails.

## Ce qui reste (étape 04)

- MSG5 (menu, comptes, Non lus / À répondre / Mentions / Groupes / Favoris, sections Plateformes / Projets /
  Catégories / épinglées, classement du fil entier par projet) : non commencé ; c'est un écran entier, repris en
  tête de l'étape 05 avec l'écran du fil.
- Fiche flottante : « Rattacher à un contact existant » (07), ouverture au survol, fil ouvert directement sur la
  bonne conversation (l'écran du fil n'a pas encore d'adresse : la bande mène à Messages filtré sur la personne).
- « Poser la question » (recherche élaborée) : étape 08. Ville, langues, adresses et champs complémentaires (29
  champs, IBAN protégé) : pas encore dans la fiche ; la colonne Ville reste vide. Transition animée grille → fiche
  (200 ms) : non faite, la fiche s'ouvre comme une page.
- Mon réseau, Carte, Évolution, Compétences, Cadeaux, Qualité du carnet : étapes 08 à 10.
