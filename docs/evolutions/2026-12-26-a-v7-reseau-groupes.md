# 2026-12-26 — A — Communication V7, étape 16E : tes groupes dans Mon réseau

C10 ([recette V7](../communication/RECETTE.md)).

## Ce qui change pour Alex

Contacts › Réseau, bloc « Tes groupes » :

- **Créer un groupe** (« Anciens du camp ») et y ajouter qui il veut, par le nom.
- Le groupe a sa zone sur la carte, son filtre, sa couleur et son importance, comme les autres cercles.
- Dans la fenêtre d'une bulle, « Ses groupes » permet de cocher un groupe et de choisir le **groupe principal** : celui de sa zone.
- Renommer, retirer de la carte (le groupe reste dans l'annuaire) ou supprimer. Aucune fiche n'est supprimée.
- Une liste déjà créée dans l'annuaire se montre sur la carte en un geste.

## Choix

- **Un groupe est une liste manuelle de l'annuaire**, pas une seconde table : un seul nom, un seul jeu de membres, jamais deux
  saisies. La fusion de deux fiches garde donc déjà les membres.
- Un groupe d'Alex passe juste après Couple, Famille proche et Amis proches. Placé en dernier, un groupe d'amis n'aurait
  jamais eu de zone : tous ses membres étaient déjà dans « Amis ».
- Entrer dans un groupe ne change ni une proximité, ni un lien, ni une étiquette, et ne crée aucun projet.
- Un nom déjà pris par un cercle de SYLAS (« Amis proches ») est refusé. Une liste dynamique ne devient pas un groupe.
- Dans Évolution, les groupes n'apparaissent pas : leur date d'entrée n'est pas connue.

## Corrigé au passage

- Dans la carte des relations d'une fiche, une bulle montrait la clé technique d'un cercle (« amis-proches ») et non son nom.

## Technique

- Migration additive `202612252259_reseau_groupes.sql` : `crm_lists.on_network`, `crm_network_people.main_group`.
- Clé d'un groupe : `liste:<identifiant>`. Actions `crm.list.*` existantes ; nouvelle action `crm.network.main_group`
  (interdite à une IA).

## Ce qui reste

- Les organisations ne sont ni un regroupement, ni un filtre de la carte ; pas de filtre par période (Évolution le couvre en partie).
