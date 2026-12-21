# 2026-12-21 — F — Communication V7, étape 04A : l'annuaire, la fiche à trois vues, les organisations suivies

Première moitié de l'étape 04 du chantier [Communication V7](../communication/README.md) (C3, C4, C7). La seconde
moitié (04B : fiche flottante M8 depuis Mails et Messages, bande des conversations C5, menu et classement de
Messages MSG5) suit dans sa propre pull request.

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

## Technique

- Migration `202612211243_annuaire_contacts.sql` (additive) : `crm_people.favorite_at`, `crm_directory_settings`,
  `crm_lists`, `crm_list_members`.
- `src/domains/crm/directory.ts`, `directory-query.ts`, `catalog.ts`, `export.ts`, `organization-view.ts` ;
  actions `crm.favorite.set`, `crm.directory.settings`, `crm.list.*` ; routes `/api/contacts/{favoris,annuaire,
listes,export}`, `/api/organizations/[id]/projets`.
- Exports sans dépendance : ZIP et PDF écrits à la main (`zipStore`, `toPdf`), CRC par `node:zlib`.
- Tests : `contacts-annuaire.test.ts` (7), `contacts-annuaire.integration.ts` (15), `v7-annuaire.spec.ts` (9).
  `lot-03` : l'organisation d'une fiche se cherche dans « Toutes », historique et cercles dans l'onglet Détails.

## Ce qui reste (étape 04)

- 04B : fiche flottante de 336 px (M8) depuis Mails et Messages, bande des conversations et « Derniers mails »
  (C5), menu, classement et liste de Messages (MSG5).
- « Poser la question » (recherche élaborée) : étape 08. Ville, langues, adresses et champs complémentaires (29
  champs, IBAN protégé) : pas encore dans la fiche ; la colonne Ville reste vide. Transition animée grille → fiche
  (200 ms) : non faite, la fiche s'ouvre comme une page.
- Mon réseau, Carte, Évolution, Compétences, Cadeaux, Qualité du carnet : étapes 08 à 10.
