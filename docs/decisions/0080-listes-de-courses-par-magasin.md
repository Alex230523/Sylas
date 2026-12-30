# 0080 — Listes de courses par magasin, « à ranger », et lien avec l'agenda

- **Date** : 2026-12-30
- **Statut** : Acceptée (demandes d'Alex du 30 décembre 2026, après une maquette : « magasin = donner un nom à une liste de courses et en avoir plusieurs », « avoir toute la liste d'un coup et pouvoir trier par magasin », « aucun magasin défini et je peux glisser-déposer », « relier la liste à un événement du calendrier et la trouver en cliquant sur l'événement »)
- **Lot** : hors lot, suite du lot 3 (liste de courses dans SYLAS seulement) et des rayons du 24 décembre

## Contexte

SYLAS n'avait qu'une liste de courses, rangée par rayon. Alex fait ses courses à plusieurs endroits et veut retrouver la bonne liste au bon moment.

## Décision

- **Un magasin est une liste avec un nom** (`shopping_lists`) : « Colruyt », « Brico », « Pharmacie ». Alex en crée autant qu'il veut, les renomme, les supprime. Pas de fiche de magasin, pas d'adresse, pas d'ordre de rayons propre.
- **Un article sans liste est « à ranger »** (`shopping_list_items.list_id` vide). C'est là qu'arrive ce que SYLAS ajoute seul (aujourd'hui : un complément de Santé au stock bas ; demain : un consommable suivi dans le stock), et ce qu'Alex ajoute sans avoir choisi de liste. « À ranger » n'est pas une liste en base : on ne peut ni la renommer ni la supprimer, et aucune liste ne peut porter ce nom.
- **Tout d'un coup, trié au choix** : « Tout » montre toutes les listes, par magasin (par défaut dès qu'une liste existe), par rayon, ou dans l'ordre d'ajout. Une pastille par liste n'en montre qu'une. Sans aucune liste, la page est celle d'avant.
- **Ranger un article** : un menu « Liste » sur la ligne, partout ; sur ordinateur, on peut aussi glisser la ligne sur la pastille d'une liste. Le menu reste le chemin de référence (clavier, téléphone, lecteur d'écran).
- **Un seul champ pour ajouter** : « lait, 2 œufs, 1 kg de farine » ajoute trois articles. La virgule sépare (sauf entre deux chiffres : « 1,5 l »), un nombre en tête et son unité font la quantité, le rayon est deviné. La quantité et le rayon se précisent encore à la main, dessous, pour un article seul. Trente articles au plus d'un coup.
- **Mode magasin par liste** : `?magasin=1&liste=…` ne montre que cette liste, par rayon.
- **Lien avec l'agenda** : une liste se relie à un rendez-vous (`event_item_id`). La liste affiche le rendez-vous et sa prochaine date ; la page du rendez-vous affiche la liste, ce qu'il reste à acheter, et un bouton pour l'ouvrir au magasin. **Rien n'est écrit dans l'agenda** ni dans l'objet iCalendar : le lien ne vit que dans SYLAS.
- **Supprimer une liste ne perd rien** : ses articles retournent « à ranger ». Supprimer le rendez-vous retire seulement le lien.
- **Écritures par des actions** `health.shopping.list.create|rename|remove|link` et `health.shopping.move`, avec les mêmes règles que la liste (une IA n'y écrit pas plus qu'ailleurs en santé). **Événement** `shopping.list_changed`, avec de nouvelles actions (`moved`, `list_created`…) : jamais un nom de liste ni d'article.

## Conséquences

- Le stock des consommables n'existe pas encore (refonte d'Inventaire, étape 3, menée dans une autre session) : quand il existera, « moins de 2 en stock » n'aura qu'à ajouter une ligne sans liste, comme le fait déjà la règle de Santé. Seuls les articles suivis dans le stock seront concernés : rien d'autre n'est compté.
- « Souvent achetés » et la copie de la liste ne tiennent pas compte des listes.
- Les tables restent à Alex : aucun accord au rôle des proches.

## Alternatives écartées

- **Un champ « magasin » en texte libre sur chaque article** : des doublons à la moindre faute de frappe, et rien à relier à l'agenda.
- **Écrire la liste dans la description du rendez-vous** : SYLAS modifierait un rendez-vous d'Apple Calendar pour un besoin qui ne regarde que lui.
- **Le glisser-déposer comme seul moyen de ranger** : inutilisable au clavier et pénible au téléphone.

## Complément du 30/12 : « Courses finies »

- En mode magasin, dès qu'un article est coché, un bouton **Courses finies** ouvre un écran de fin (`/courses?fini=1`, avec `&liste=` pour une seule liste).
- L'écran montre le panier (ce qui a été coché depuis moins de douze heures) et ce qui n'a pas été trouvé. **Ranger** retire les articles cochés ; les autres restent sur la liste.
- « Vider les cochés » (`health.shopping.clear`) accepte maintenant une liste (`{ list }` : `a-ranger` ou un identifiant) : finir les courses d'un magasin ne touche pas aux autres listes. Sans liste, le comportement d'avant.
- Une case **« C'est un objet à garder »** par article : au rangement, l'article est créé dans les objets de l'inventaire (action existante `inventory.object.create`), avec la date d'achat du jour. Rien n'est créé sans cette case : SYLAS ne devine pas ce qui est un objet.
- Les objets sont créés avant de vider le panier : si une création échoue, le panier reste entier.
- Le lien avec le stock est décrit plus bas (« Courses et consommables »).

## Complément du 30/12 : budget des courses sur la page

- La page Courses montre, à côté de la liste, le **budget courses du mois** : dépensé, prévu, reste. Lecture seule (`groceryBudget`, `src/domains/finances/groceries.ts`).
- Le chiffre vient du budget personnel lu dans Actual : les catégories de dépense dont le nom contient « courses », « alimentation », « alimentaire », « supermarché », « épicerie » ou « nourriture ». Leurs noms sont affichés sous le chiffre.
- Sans catégorie de ce nom, ou sans budget relié : pas de panneau. Rien n'est deviné.
- **Pas de montant de ticket saisi à la main** : les dépenses de SYLAS viennent de la banque, et un ticket saisi ferait un second compte des mêmes achats. La page dit que l'achat du jour n'y est pas encore.
- Pas affiché en mode magasin ni sur « Courses finies ».

## Complément du 30/12 : ordre des rayons par magasin

- Chaque liste garde son ordre de rayons (`shopping_lists.aisle_order`, migration `202612301608_courses_ordre_rayons.sql`) : dans « Cette liste », « Ordre des rayons dans ce magasin », un bouton Monter et un bouton Descendre par rayon, et « Remettre l'ordre habituel ».
- L'ordre sert quand une seule liste est à l'écran, et en mode magasin de cette liste. Dans « Tout » et « À ranger », l'ordre habituel.
- Tableau vide = ordre habituel ; un rayon absent du tableau vient après les autres (`aisleOrder`). Un rayon ajouté plus tard à SYLAS n'oblige donc à rien.
- Action `health.shopping.list.aisles`, route `PUT /api/shopping/listes/:id/rayons`. L'événement dit seulement `list_ordered`.

## Complément du 30/12 : courses et consommables

Les consommables de l'inventaire (#338) sont arrivés sur `main` ; le lien demandé par Alex se branche dessus.

- **Sous le seuil, dans la liste.** Quand un consommable passe sous son seuil d'alerte (2 par défaut, réglable par article), au moment où son alerte part, une ligne à son nom arrive dans la liste de courses, **sans magasin** (« À ranger »), marquée « ajouté par SYLAS (stock bas) ». Alex la range par le menu ou en la glissant. Seuls les consommables suivis sont concernés : rien d'autre n'est compté.
- **Une seule ligne.** Une ligne ouverte par consommable (`shopping_list_items.consumable_item_id`, index unique). Si Alex a déjà écrit le même article à la main, SYLAS n'ajoute rien.
- **Racheté sans la liste.** Si le stock remonte au-dessus du seuil depuis l'inventaire, la ligne posée par SYLAS et pas encore cochée est retirée.
- **Courses finies.** Pour un consommable coché, l'écran propose « Remis en stock » avec un nombre (celui écrit sur la ligne, sinon 1). « Ranger » ajoute ce nombre au stock et vide le panier dans **une seule transaction** (`finishShopping`, `src/domains/inventory/consumable-shopping.ts`, par l'action `health.shopping.clear { list?, restock }`). Seule une ligne posée par le stock bas, cochée et dans la liste qu'on range, peut remettre du stock.
- **Consommable supprimé** : sa ligne reste sur la liste comme un article ordinaire.
- Les médicaments suivis dans Santé gardent leur règle propre (inchangée).
- Migration `202612301609_courses_consommables.sql`. Les événements ne portent ni nom ni quantité restante.
