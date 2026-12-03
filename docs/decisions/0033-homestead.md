# 0033 — Homestead : des espaces croisés avec les systèmes vitaux, des annonces lues sans outil

- **Date** : 2026-12-03
- **Statut** : Acceptée
- **Lot** : 07

## Contexte

Le Homestead est le projet d'autonomie d'Alex : une maison avec potager, eau, énergie, ateliers… Dans Notion, il vit dans trois bases liées : « Rooms » (les espaces, avec leurs zones, leur statut, leur priorité, leur phase et un budget), « Catégories élément » (ce qu'il faut acheter ou installer, avec un coût) et « Plantes et arbre » (cycle, mois de semis, de plantation et de récolte, exposition, sol, résistance, toxicité, usages).

Le cahier des charges ajoute : le financement relié aux finances, la recherche d'un terrain notée sur ses critères, un calendrier potager et un dossier de transmission. Les annonces de terrain arrivent par **mail** (alertes des sites immobiliers) : un contenu extérieur.

## Décision

- **Un espace** (`homestead_spaces`, élément `homestead_item` avec `metadata.sub = "space"`) porte des **zones** (14 codes fixes, dont les quatre systèmes vitaux : eau, énergie, nourriture, déchets), un état (idée → fait), une priorité, une **phase** (1 à 9) et un budget. La vue d'ensemble croise zones × espaces × budget × dépensé.
- **Un élément** (`homestead_elements`, `metadata.sub = "element"`) a un coût, un état (à étudier, choisi, acheté, installé), une adresse web, et appartient à un ou plusieurs espaces.
- **Le financement** relie des transactions d'Actual (lot 4, ADR 0026) à un espace par un lien `part_of` : le dépensé est leur somme. SYLAS propose les dépenses des 90 derniers jours ; rien n'est écrit dans Actual.
- **Une plante** (`plants`, élément `plant`) garde les champs de la base Notion, en codes (pas en texte libre), et un espace facultatif. **Le calendrier potager** : chaque matin à 8 h 20, la règle crée **une tâche par geste et par mois** (semer, planter, récolter ; échéance le 15), reliée aux plantes concernées ; la table `garden_reminders` empêche le doublon même si la règle repasse. On sème ou plante ce qui est à acheter ou en terre, on ne récolte que ce qui est en terre ; les idées et les abandons ne comptent pas.
- **Un terrain** (`land_listings`, élément `land_listing`) est une annonce : adresse (unique), commune, prix, surface, état (nouvelle, à visiter, favorite, écartée) et trois notes d'Alex de 1 à 5 (isolement, accès, climat). La **note sur 100** est calculée (jamais stockée) depuis les critères (`land_criteria` : prix maximum, surface minimum) et ces notes ; elle dit sur combien de critères elle porte.
- **« Annonces de terrain »** : un mail trié (`mail.triaged`) de moins de 14 jours dont l'expéditeur appartient aux **domaines choisis par Alex** (immoweb.be, zimmo.be, immovlan.be, logic-immo.be par défaut ; sous-domaines compris, faux domaines refusés) est mis en file ; le worker le fait lire par **Claude Haiku, sans aucun outil**, mail encadré comme donnée non fiable, réponse validée par un schéma (adresse http(s) seulement, nombres bornés, 20 annonces au plus). Chaque annonce est rangée **sans doublon d'adresse** et reliée au mail (`created_from`). Pas de proposition à valider ici : une annonce rangée ne fait rien d'autre qu'exister, et Alex l'écarte d'un clic.
- **Le dossier de transmission** est une page imprimable : espaces par phase, éléments, plantes, et toutes les notes de la catégorie « Homestead ».
- **Import Notion** (avec les notes, ADR 0032) : Rooms → espaces, Catégories → éléments (relations vers les espaces gardées), Plantes → plantes (espace gardé). Les libellés de Notion sont traduits en codes, accents et casse ignorés (« Plannification », « Extrème » compris) ; une valeur inconnue est **signalée dans l'essai et laissée vide**, jamais inventée. Rejouable : ce qui existe déjà n'est ni recréé ni modifié.
- Les événements `homestead.*` ne portent ni nom, ni lieu, ni prix.

## Conséquences

- Un mail piégé peut au pire ranger une fausse annonce (adresse web et nombres validés) : il ne peut rien envoyer, rien supprimer, rien acheter.
- La note d'un terrain change quand Alex change ses critères : c'est voulu (elle n'est pas stockée).
- Le potager ne demande rien à Claude.
- Les zones sont une liste fermée : en ajouter une est un changement de code (migration et libellé), pas une saisie.

## Alternatives écartées

- **Laisser Claude chercher les annonces sur le web** : contenu extérieur non borné, et des sites qui l'interdisent ; les alertes mail sont ce qu'Alex reçoit déjà.
- **Proposer chaque annonce à valider** : trop de clics pour une liste qu'on trie de toute façon ; l'état « écartée » suffit.
- **Stocker la note sur 100** : elle deviendrait fausse à chaque changement de critères.
- **Des zones libres (texte)** : la vue zones × systèmes ne tiendrait pas, et l'import Notion créerait des variantes.
