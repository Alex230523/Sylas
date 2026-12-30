# Listes de courses par magasin

- **Date** : 30 décembre 2026
- **Branche** : `claude/courses-listes-magasins`, partie de `main`.
- **Demande d'Alex** : une maquette de la liste de courses (canevas « SYLAS — maquette de la liste de courses »), puis : plusieurs magasins, un magasin = une liste avec un nom, toute la liste d'un coup triable par magasin, « à ranger » pour ce qui n'a pas de magasin, glisser-déposer, lien avec un rendez-vous de l'agenda.
- **Décision** : [ADR 0080](../decisions/0080-listes-de-courses-par-magasin.md).

## Ce qui change

- **Courses** : des pastilles « Tout », « À ranger », puis une par liste, avec le nombre d'articles et la date du rendez-vous relié. « Nouvelle liste » en crée une.
- **Tout** : toute la liste d'un coup, par magasin, par rayon ou dans l'ordre d'ajout.
- **Ranger** : un menu « Liste » sur chaque ligne ; sur ordinateur, la ligne se glisse sur une pastille.
- **Une liste** : ajouter y range l'article ; « Mode magasin » ne montre qu'elle ; à droite, « Cette liste » : rendez-vous relié, nom, suppression.
- **Agenda** : la page d'un rendez-vous relié montre la liste et « Ouvrir au magasin ».
- **Un seul champ** : « lait, 2 œufs, 1 kg de farine » ajoute trois articles, quantité lue et rayon deviné ; « Préciser la quantité ou le rayon » reste dessous pour un article seul.
- Sans aucune liste, le reste de la page Courses est inchangé.

## Ce qui n'est pas fait

- **Stock sous 2 → « À ranger »** : attend les consommables (refonte d'Inventaire, étape 3, autre session). Le point d'arrivée est prêt : une ligne sans liste.
- **Écran « Courses finies »** de la maquette (remise en stock, objet proposé à l'inventaire, montant du ticket) : même attente.
- Ordre des rayons propre à un magasin.

## Vérifié

- Voir la pull request pour les chiffres. Articles, listes et rendez-vous fictifs ; rien n'a été essayé sur la base d'Alex.

## À faire par Alex

- Une migration au déploiement : `202612301444_courses_listes.sql` (une table, une colonne).

## Suite du même jour : « Courses finies »

- Fait : écran de fin de courses depuis le mode magasin (panier, articles pas trouvés, bouton « Ranger »), vidage limité à la liste ouverte, case « C'est un objet à garder » qui crée l'objet dans l'inventaire avec la date d'achat du jour.
- Testé : intégration `courses-listes` (vidage par liste), bout en bout `courses` (parcours complet à 390 px, axe).
- Reste : le lien avec le stock (remise en stock à l'achat, article proposé sous le seuil), qui attend les consommables de la refonte de l'Inventaire.

## Suite du même jour : budget des courses

- Fait : panneau « Budget courses » à côté de la liste (dépensé, prévu, reste du mois), lu dans les catégories de courses du budget personnel.
- Testé : unitaire `courses-budget` (noms reconnus), intégration `courses-budget` (somme, mois, absence de catégorie). Pas de test de bout en bout : la base de ces tests n'a pas de budget relié, le panneau n'y apparaît pas.
- Jamais vu avec le vrai budget d'Alex : le nom de ses catégories n'est pas connu ici.

## Suite du même jour : ordre des rayons par magasin

- Fait : un ordre de rayons par liste, réglable dans « Cette liste », suivi sur la liste et en mode magasin. Nouvelle migration `202612301445_courses_ordre_rayons.sql`, à appliquer avec celle des listes.
- Testé : unitaire `shopping-aisles`, intégration `courses-listes`, bout en bout `courses` (réglage, effet sur la liste et en mode magasin, retour à l'ordre habituel).

## Suite du même jour : courses et consommables

- Fait : consommable sous son seuil → ligne « À ranger » ; « Courses finies » remet le stock à niveau ; racheté depuis l'inventaire → la ligne de SYLAS s'en va. Migration `202612301510_courses_consommables.sql`.
- Testé : intégration `courses-consommables` (4 cas) et `consommables` inchangée ; bout en bout `courses` (stock bas, mode magasin, remise en stock).
- Reste, côté courses : rien de connu. Le montant du ticket saisi à la main a été écarté (voir l'ADR).
