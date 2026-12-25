# Atlas — la liste de souhaits détaillée (25/12/2026)

Suite de l'atlas ([lots 1 à 9](2026-12-24-e-atlas-pin-traveler.md)). Branche `claude/atlas-souhaits`. Jusqu'ici un souhait n'était qu'un statut de lieu (« Souhait » sur la carte et dans les listes) : rien ne disait lequel passait avant, quand, ni pour combien.

## Ce qui change

- **Voyages › Souhaits** (`/voyages/souhaits`), nouvelle page du menu.
  - « Comparer mes souhaits » : un tableau — lieu, priorité, quand (saison et année visées), durée, budget, coût par jour, mis de côté (montant, part du budget, reste). Tri par priorité, moment, budget, coût par jour ou nom ; le tri est dans l'adresse (`?tri=budget`).
  - « Ajouter un souhait » : un lieu (nom, pays) et son détail, d'un seul geste. Toutes les cases du détail sont facultatives.
  - « Devenus des voyages » et « Souhaits réalisés » : le fil de chaque souhait.
- **Fiche d'un lieu**, panneau « Souhait » : le même détail à corriger, « Retirer des souhaits », et « En faire un voyage ». Sur un lieu sans visite qui n'est pas un souhait, le panneau s'appelle « En faire un souhait » : l'enregistrer en fait un.
- **« En faire un voyage »** crée un voyage au nom du lieu, avec ce lieu pour première étape et le budget noté ; avec deux dates c'est un voyage à venir, sans dates une idée de voyage. La page du voyage s'ouvre.

## Règles

- **Rien n'est deviné.** Une case vide s'écrit « — », jamais zéro. Un souhait sans valeur se range après les autres, quel que soit le tri. Le coût par jour demande un budget et une durée ; la part mise de côté demande un budget et une épargne notée.
- **Le total** additionne seulement les budgets notés et dit combien de souhaits en ont un. Il compte les souhaits ouverts et ceux devenus des voyages, pas les réalisés.
- **Le fil** : « souhait » porte le jour où le détail a été noté pour la première fois (une épingle importée comme souhait et jamais détaillée n'a pas de jour) ; « voyage prévu » porte le jour où le voyage est né du souhait ; « réalisé » ne s'écrit pas, il se lit dans les jours de visite du lieu, posés quand le voyage est vécu. « J'y suis allé » sans date donne « réalisé » sans jour.
- **Un voyage à la fois** par souhait. Le voyage retiré, le souhait redevient un souhait et se replanifie.
- **Un lieu déjà visité** ne devient pas un souhait. Un souhait remis « à confirmer » quitte la liste ; son détail est gardé et revient s'il redevient un souhait. « Retirer des souhaits » efface le détail : une épingle importée redevient « à confirmer », un lieu saisi n'a plus de statut. Le lieu et le voyage déjà créé restent.
- **Enregistrer remplace tout le détail** : le formulaire envoie toutes les cases, une case vidée est effacée.

## Comment

- Migration `202612251521_atlas_souhaits.sql` : table `travel_wishes` (une ligne par lieu). Additive ; non appliquée en production.
- `src/domains/travel/wish-compare.ts` (pur, lu aussi par le navigateur) : libellés, tri, coût par jour, épargne, totaux, fil. `wishes.ts` : lecture et écriture.
- Actions : `travel.wish.create` et `travel.wish.save` (une IA peut préparer un souhait seule, comme elle prépare un voyage) ; `travel.wish.plan` et `travel.wish.remove` demandent la validation d'Alex.
- Routes : `POST /api/voyages/souhaits`, `PUT` et `DELETE /api/voyages/lieux/:id/souhait`, `POST /api/voyages/lieux/:id/souhait/voyage`.
- Événements `travel.wish_saved`, `travel.wish_removed`, `travel.wish_planned` : ils disent qu'un souhait a bougé, jamais le lieu, le budget ni les envies notées.
- Pas de dépendance.

## Ce que ce lot ne fait pas

- Compagnons, hébergements, restaurants, événements, documents, liens et tâches comme champs séparés : une seule zone de texte libre (« Ce que je veux y faire, où dormir, où manger »).
- Comparaison avec l'agenda (périodes libres) : le tableau montre la saison et l'année visées, il ne lit pas l'agenda.
- L'épargne est un montant noté à la main ; rien n'est lu dans Finances.
- L'assistant rend toujours la liste des souhaits sans leur détail ; l'export ne contient pas le détail.
- Monnaie : euros seulement.

## Vérifié

Voir la pull request.
