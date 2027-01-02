# Organisations : un profil par type

- **Date** : 2 janvier 2027
- **Branche** : `claude/organisations-types`, partie de `main` à `39b17c48`
- **Demande d'Alex** : « Quand c'est organisation faire un profil type : propose les choses, par exemple chez les tigerstorms il y a les contacts des équipes adverses. » Maquette « À valider · Contacts, fiches et groupes », partie 4, validée. Lot 2 sur 3.

## Ce qui change

1. **Type d'organisation.** Club adverse, fédération ou ligue, sponsor, pouvoir subsidiant, fournisseur, école ou unif, autre. Il se choisit à la création (facultatif) ou sur la page, bouton « Choisir un type » puis « Modifier le profil ».
2. **Champs proposés selon le type.** Club adverse : division, salle, couleurs, prochain match, dernier match. Fédération : rôle, dates à retenir. Sponsor : montant, période, promis en échange. Subsidiant : dossier, montant demandé, montant reçu, échéances. Fournisseur : numéro de client, ce qu'il fournit, garantie. École : faculté, années. Tous facultatifs ; un champ vide ne s'affiche pas.
3. **Changer de type n'efface rien.** Les valeurs vivent ensemble dans `crm_organizations.profile` ; l'écran n'envoie que les champs du type affiché.
4. **Les personnes du club.** « Ajouter une personne » : une fiche et un rôle (Coach, Responsable, Personne de contact… ou un texte libre). La fiche de la personne ne change pas : c'est une affiliation datée, celle du parcours. « Retirer » enlève le rôle ; un ajout du jour même fait par erreur est effacé.
5. **Listes.** Le type se lit dans la liste des organisations et dans l'en-tête de la page. L'onglet Personnes montre le nom de chaque personne affiliée (avant : le mot « Fiche »).

## À savoir

- Migration `202701020149_organisations_types` : deux colonnes sur `crm_organizations` (`kind`, `profile`). Rien d'autre ne bouge.
- Les matchs se notent à la main. Les relier à un rendez-vous de l'agenda, annoncé dans la maquette, n'est pas fait.
- Les montants d'un sponsor ou d'un subside sont du texte libre : ils ne vont pas dans Finances.
- Aucune dépendance nouvelle.

## Tests

- Intégration : `organisations-types.integration.ts` (type, fusion des champs, changement de type, événement sans contenu, rôles).
- Bout en bout : `organisations-types.spec.ts` (5 parcours, axe compris).
