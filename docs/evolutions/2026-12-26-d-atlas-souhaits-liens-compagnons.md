# Atlas — liens et compagnons d'un souhait (26/12/2026)

Suite de [la liste de souhaits](2026-12-25-e-atlas-souhaits.md). Branche `claude/atlas-souhaits-liens-compagnons`.

## Ce qui change

- **Fiche d'un lieu souhaité**, panneau « Souhait » : une liste de **liens** (adresse et libellé facultatif) et une liste **« Avec qui »** (personnes du carnet), chacune avec son ajout et son retrait.
- **Voyages › Souhaits** : une colonne « Avec » apparaît dès qu'un souhait a un compagnon.
- **« En faire un voyage »** : les compagnons du souhait deviennent les accompagnants du voyage (tout le voyage, confirmés ce jour-là). Le souhait garde sa liste.

## Règles

- **Un lien est seulement un lien à cliquer.** SYLAS ne va jamais le lire, n'en tire ni titre ni image. Il s'ouvre dans un autre onglet, sans donner la page d'origine au site (`noopener noreferrer`).
- **Seules les adresses `http://` et `https://` sont acceptées**, sans identifiant ni mot de passe dans l'adresse, 2 000 caractères au plus. La base le vérifie aussi. Pas de doublon ; 20 liens et 20 compagnons au plus par souhait.
- **Un compagnon est noté par Alex seulement** : rien n'est déduit d'un mail, d'une photo ou d'un événement. Module Contacts éteint : la liste n'est ni lue ni montrée, et rien ne s'y ajoute ; les liens restent.
- Une personne retirée du carnet n'est plus montrée.
- **Fusion de deux fiches** : le souhait repris par la fiche gardée arrive avec ses liens et ses compagnons ; si la fiche gardée a déjà son souhait, ceux de l'autre partent avec elle (comme son détail). **Retirer des souhaits** efface liens et compagnons.
- **Fusion de deux fiches du carnet** : le compagnon suit la fiche gardée, une fois par souhait ; annuler la fusion le rend à la fiche d'origine (une ligne de plus dans `src/domains/crm/merge.ts`, comme pour les accompagnants d'un voyage).
- **Événement** `travel.wish_extras_changed` : dit seulement quelle liste a bougé (`links` ou `companions`) et dans quel sens. Jamais l'adresse, le libellé ni la personne.
- **Couche d'actions** : `travel.wish.link.add` se fait seule (comme le détail d'un souhait) ; `travel.wish.link.remove`, `travel.wish.companion.add` et `travel.wish.companion.remove` demandent la validation d'Alex quand une IA les propose.

## Comment

- Migration `202612261406_souhaits_liens_compagnons.sql` : tables `travel_wish_links` et `travel_wish_companions`, attachées à `travel_wishes` (elles le suivent quand il change de fiche, disparaissent avec lui). **À appliquer par Alex au déploiement.**
- `src/domains/travel/wish-extras.ts` : lectures (`wishExtras`, `wishCompanionNames`) et écritures.
- Routes `POST /api/voyages/lieux/[id]/souhait/liens`, `DELETE …/liens/[lien]`, `POST …/souhait/compagnons`, `DELETE …/compagnons/[personne]`.
- Aucune dépendance nouvelle.

## Ce que ce lot ne fait pas

- Liens et compagnons d'un souhait dans l'export, dans la version partageable et dans les réponses de l'assistant : ils restent sur la fiche.
- Modifier un lien (on le retire et on le remet) ; ordonner les liens à la main.
- Documents et tâches d'un souhait ; comparaison des souhaits avec l'agenda.
- Un compagnon retiré du souhait après « En faire un voyage » reste accompagnant du voyage : les deux listes vivent ensuite séparément.
