# 2026-12-26 — B — Communication V7, étape 16F : organisations et dernier contact dans Mon réseau

C10 ([recette V7](../communication/RECETTE.md)).

## Ce qui change pour Alex

Contacts › Réseau :

- Filtre **Organisation** : les personnes d'une organisation, d'après leur fiche.
- Filtre **Dernier contact** : depuis un mois, trois mois ou un an ; il y a plus d'un an ; aucun connu.
- Sous les filtres : combien de personnes correspondent, **qui est hors de la carte**, et « Effacer les filtres ».
- Bloc « Tes groupes » › « Organisations sur la carte » : une organisation choisie a sa zone, son filtre et son importance.

Les deux filtres existent aussi dans la carte des relations d'une fiche.

## Choix

- Les membres d'une organisation viennent des fiches (champ Organisation ou poste en cours), comme dans l'annuaire. Rien n'est
  ressaisi ; ils se changent sur la fiche. Un poste terminé ne compte pas.
- Aucune organisation n'est montrée d'office : il y en a bien plus que la carte ne peut en porter.
- « Dernier contact » : dernier mail, message ou appel, ou dernière rencontre confirmée. Une invitation ou une note ne compte pas.
  Pour revoir le réseau à une date passée, c'est toujours « Évolution ».
- Une organisation montrée ne change ni une proximité, ni une fiche, ni un lien.

## Technique

- Migration additive `202612261016_reseau_organisations.sql` : `crm_organizations.on_network`.
- Clé d'un groupe : `organisation:<identifiant>`. Action `crm.network.organization` (interdite à une IA).
- Filtres sortis de `network-graph.tsx` dans `network-filters.tsx`.
