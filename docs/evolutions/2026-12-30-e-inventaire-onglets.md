# 2026-12-30 — E — Inventaire, étape 1 : les onglets

Première étape de la refonte d'Inventaire demandée par Alex le 30/12 (huit étapes ; suivi dans le projet « Perso »).

## Ce qui change pour Alex

- **Bibliothèque** contient maintenant les livres : l'onglet « Livres » disparaît.
- En haut de Bibliothèque : la **recherche** (titre, auteur, ISBN) et le filtre par état, avant le choix de la maison. Elle vaut pour « Chez moi » et pour le Homestead, et garde la maison choisie.
- Un bouton **« + Ajouter un livre »** ouvre une fenêtre avec l'ajout complet : scan du code-barres, ISBN, fiche à la main.
- Une recherche montre ses résultats juste sous la barre ; sans filtre, « Tous les livres » ferme la page.
- **Objets** a trois sous-onglets : Objets, Prêts, Pour l'assurance. Prêts et « Pour l'assurance » quittent la barre du module.

## Choix

- Aucune donnée touchée, aucune migration : seuls les écrans et le menu changent.
- Les adresses restent : `/inventaire/livres` mène à Bibliothèque (filtre compris), les fiches `/inventaire/livres/<id>` ne bougent pas, `/inventaire/prets` et `/inventaire/assurance` répondent toujours (les notifications y mènent).
- Le plan du site sait qu'une adresse peut être rangée sous un autre onglet (`also`) : la fiche d'un livre allume « Bibliothèque », Prêts allume « Objets ».

## Reste (étapes suivantes)

Wishlist au format Notion, consommables, courses par magasin, un onglet par logement, ticket d'achat lu, papiers dans Documents, lien public de la wishlist.
