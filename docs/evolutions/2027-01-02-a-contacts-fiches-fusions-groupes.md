# Contacts : surnom, étoiles, fusion à la main, liens et groupes

- **Date** : 2 janvier 2027
- **Branche** : `claude/contacts-fiches`, partie de `main` à `7f6300f1`
- **Demande d'Alex** : un surnom dans les champs ; fusionner deux fiches à la main ; une fiche qui complète les informations des deux ; d'autres liens que les projets (famille, amis, connaissances, groupes comme « potes de l'unif ») ; pas de précision obligatoire quand il choisit un projet ; une étoile qui met les gens en avant. Maquette « À valider · Contacts, fiches et groupes » validée (« Okok parfait code tout »). Lot 1 sur 3.

## Ce qui change

1. **Surnom.** Un champ « Surnom » dans le formulaire de la fiche. Il se montre à côté du nom (fiche, cartes et lignes de l'annuaire) et la recherche le trouve. C'est le surnom principal de « Détails » : les autres surnoms notés là ne bougent pas. Il ne part jamais vers iCloud.
2. **Étoile.** Cliquable dans chaque carte et chaque ligne de l'annuaire ; « Mettre une étoile » sur une sélection (`crm.favorite.set_many`). Les favoris passent devant dans tous les tris (avant, ils restaient à leur place).
3. **Fusion à la main.** « Fusionner avec… » sur une fiche ouvre une recherche, puis le comparatif ; deux personnes cochées dans l'annuaire proposent « Fusionner ces deux fiches ». L'écran montre **la fiche complète** avant de valider, avec l'origine de chaque ligne (Fiche A, Fiche B, A + B). Un désaccord se tranche, ou se réécrit (« Écrire autre chose » : prénom, nom, organisation, fonction).
4. **Défaut corrigé.** La fusion perdait l'adresse postale de la fiche écartée. Elle est reprise, sans doubler une adresse que les deux fiches ont. L'annulation la rend.
5. **iPhone.** La case « Supprimer le doublon d'iCloud, donc aussi de l'iPhone et du Mac » est cochée d'office (choix d'Alex) ; elle se décoche. Carnet en lecture seule : la case n'est pas proposée, l'écran le dit.
6. **Liens et groupes** (bouton de la fiche). Famille et Amis sont les cercles existants (étiquettes, ils rangent aussi les rendez-vous). Connaissances et Collègues sont des liens hors projet. Les groupes sont les listes manuelles de l'annuaire, créées sur place. Un projet se choisit seul : la précision est facultative.
7. **Précision facultative.** Un rôle porte toujours un type : le type « Contact » (migration `202701020048_contacts_lien_sans_precision`) est le rôle sans précision. Il vaut aussi dans « Fiches proposées ».
8. **Retirer un lien.** `crm.role.withdraw` : posé le jour même, le lien disparaît (erreur de saisie) ; plus ancien, il se termine et reste dans l'historique.
9. **Ranger à plusieurs.** « Ranger dans un groupe » sur une sélection : un groupe existant, ou un nouveau.

## À savoir

- Le bouton « ★ Favori » de la fiche garde son texte. L'étoile ronde est celle de l'annuaire.
- Une fiche reliée à un projet par un rôle montre maintenant ce projet dans son en-tête, même sans tâche ni rendez-vous en commun.
- Aucune dépendance nouvelle.

## Tests

- Unitaires : `contacts-annuaire.test.ts` (favoris devant), `contacts-dedupe-35.test.ts` (adresse reprise, valeur écrite).
- Intégration : `contacts-fiches.integration.ts` (surnom, étoiles, liens, groupes, fusion et annulation), `contacts-annuaire.integration.ts` adapté.
- Bout en bout : `contacts-fiches.spec.ts` (5 parcours, axe compris).

## Reste de la maquette

- Lot 2 : un profil d'organisation par type (club adverse, fédération, sponsor, pouvoir subsidiant, fournisseur, école).
- Lot 3 : photos de profil (iCloud complété ; WhatsApp, Messenger, Instagram à essayer par Beeper).
