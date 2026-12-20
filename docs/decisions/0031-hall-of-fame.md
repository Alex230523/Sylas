# 0031 — Hall of Fame : les trophées se gagnent seuls, les réservations se rangent d'un clic

- **Date** : 2026-12-03
- **Statut** : Acceptée
- **Lot** : 06

## Contexte

Le module Hall of Fame du lot 6 est la mémoire des réussites : trophées automatiques, billets (ciné, concerts, vols, hôtels…), frise de vie, objectifs de l'année et récap annuel, avec le texte à graver sur le cadre hexagonal de l'année. La bucket list est la liste « Lore » de Notion, importée au lot 1 en éléments `goal` (`metadata.list = "lore"`).

Les sources sont les autres modules (sport, voyages, agenda, mails) : un trophée doit naître sans qu'Alex ait rien à saisir, sans jamais être donné deux fois. Les billets arrivent surtout par mail, c'est-à-dire par un **contenu extérieur** : la règle du projet interdit de donner un outil d'action à l'IA quand elle lit un mail.

Choix d'Alex au démarrage : les réservations sont **proposées, il valide**.

## Décision

- **Un billet est un élément `ticket`** (table `tickets`) : sorte (15 catégories), lieu, ville, pays, jour et heure, prix, voyage, événement de l'agenda et mail d'origine reliés. Un billet daté pendant un voyage **rejoint seul ce voyage**. La référence de réservation n'est **pas** gardée : elle reste dans le mail.
- **« Réservation → tout se range »** en trois temps :
  1. un mail trié « billet » (lot 2) de moins de 30 jours est mis en file (`booking_extractions`) ;
  2. le worker le fait lire par **Claude Haiku sans aucun outil**, le mail encadré comme donnée non fiable ; la réponse (sorties structurées) est **validée par un schéma**, un champ mal formé devenant « inconnu » ;
  3. SYLAS en fait une **proposition** (`file_booking`) qu'il décrit lui-même. Au clic d'Alex sur « Valider », tout se fait dans une transaction : le billet, l'événement dans l'agenda, le voyage créé (vol, hôtel, location, ou train sur plusieurs jours) ou rejoint, les pièces jointes PDF envoyées dans Documents (trois au plus). Refuser ne crée rien.
- **Un trophée automatique a un code unique** (`pays-jp`, `medaille-seances-100`, `bucket-<id>`…) : la base refuse le doublon, et l'attribution prend un verrou. La règle « Trophées automatiques » écoute les records, médailles, compétences et objectifs du Sport, les nouveaux pays, les lignes de bucket list cochées et les objectifs de l'année ; chaque matin (7 h 15) elle note les visites des voyages commencés, recalcule les objectifs et **rattrape** ce qu'un événement aurait manqué. Seuls les trophées hors sport sont notifiés (le Sport notifie déjà ses médailles et records), et seulement s'ils datent de moins de 7 jours.
- **Alex peut ajouter ses propres trophées** (un permis, un diplôme…) ; retirer un trophée l'archive (journal d'audit) ; le code d'un trophée automatique retiré reste pris, il n'est jamais redonné.
- **Les objectifs de l'année** (`life_goals`) se mesurent seuls : pays, nouveaux pays, voyages, billets (d'une sorte ou de toutes), séances, kilomètres, trophées, lignes de la bucket list, ou une valeur tenue à la main. Le rythme (en avance, dans les temps, en retard) compare le pourcentage atteint à la part de l'année écoulée.
- **Le récap de l'année** (`year_recaps`) est calculé le 31 décembre (et sur demande) depuis les tables des modules. Le **texte du cadre** — huit lignes de 32 caractères au plus — est proposé par Claude Sonnet à partir **des chiffres seulement**, ou composé par SYLAS sans IA ; un texte écrit par Alex n'est jamais remplacé.
- **L'idée du mois** : le 1er du mois (ou dans la première semaine si le NAS dormait), une ligne de la bucket list, choisie par Claude Haiku selon la saison et les week-ends libres de l'agenda, parmi des références qu'il ne peut pas inventer (`b1`, `b2`…) ; sans IA, SYLAS en choisit une, stable dans le mois. Une ligne proposée ne revient pas avant six mois.
- **La frise de vie** rassemble voyages, billets, trophées, lignes cochées et objectifs atteints, par année.
- Les événements (`hof.*`) ne portent aucun contenu : ni titre, ni lieu, ni montant.

## Conséquences

- Un mail piégé peut au pire produire une proposition fausse, qu'Alex lit avant de valider ; il ne peut rien créer, rien envoyer, rien supprimer.
- Un billet n'existe qu'une fois par mail (index unique) ; relire un mail ne double rien.
- Les trophées du passé se rattrapent seuls au premier passage (pays visités, médailles déjà gagnées), sans notification en rafale.
- Le texte du cadre peut partir chez Claude : il ne contient que des chiffres et des noms de pays ; aucun titre de billet ni de voyage.

## Alternatives écartées

- **Laisser Claude créer le billet et le voyage avec des outils** : un mail est un contenu extérieur ; un outil d'action ouvrirait la porte à l'injection de prompt.
- **Analyser les billets PDF eux-mêmes** : le corps du mail suffit presque toujours ; le PDF part dans Documents (Paperless le lit).
- **Recalculer les trophées à chaque affichage** : impossible de garder une date de gain, et la frise changerait selon les données du jour.
- **Garder la référence de réservation** : utile une fois, sensible toujours ; le mail relié la donne.

## Mise à jour — plan unique 43 (20 décembre 2026)

Un objectif du Sport n'entre plus au Hall of Fame d'office. L'objectif porte une option « Inscrire au Hall of Fame », **désactivée par défaut** ; le trophée n'arrive que si elle est cochée et que le résultat est acquis (volume atteint, ou course au temps confirmé par Alex). Raison : tout objectif atteint n'est pas une réussite qu'Alex veut garder, et le temps d'une montre n'est pas le temps officiel. Le code (`objectif-sport-<id>`) ne change pas : une seule inscription, un trophée retiré ne revient pas, et les trophées déjà gagnés restent (la migration coche l'option de leurs objectifs). Les autres trophées automatiques ne changent pas.
