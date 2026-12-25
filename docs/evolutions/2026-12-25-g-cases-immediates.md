# 2026-12-25 — G — Une case cochée se voit tout de suite

Suite de l'audit de vitesse du 25/12/2026. Précision d'Alex : la lenteur, c'est « le délai à chaque fois que je
clique sur un bouton ou une action ». Rien ne change à l'écran, sauf que la case répond au doigt.

## Le constat (mesuré)

Une action attend deux allers-retours avant de se voir : l'écriture, puis la relecture de toute la page
(`router.refresh()`). Entre les deux, rien ne bouge. Mesuré dans la page, données de démonstration :

| Geste                           | Ordinateur  | Téléphone simulé (4G, processeur ÷ 4) |
| ------------------------------- | ----------- | ------------------------------------- |
| Cocher une tâche (Tâches)       | 0,3 à 0,4 s | 0,9 à 1,0 s                           |
| Cocher une tâche (Aujourd'hui)  | 0,5 à 0,6 s | 1,5 s                                 |
| Ajouter un article              | 0,1 à 0,3 s | 0,8 s                                 |
| Cocher un article (case native) | immédiat    | immédiat                              |

Les deux premières colonnes de l'ordinateur comprennent le temps de l'outil de test ; dans la page, l'écran change
75 à 190 ms après le clic. Sur un téléphone, chaque aller-retour coûte la latence du réseau, deux fois.

## Ce qui change

- `src/components/use-instant.ts` : `useInstant(liste)`. La valeur choisie s'affiche tout de suite ; elle ne vaut que
  pour la liste reçue du serveur à ce moment. Dès que la page relue en apporte une nouvelle, c'est elle qui fait foi ;
  un échec retire la valeur et l'erreur s'affiche comme avant.
- `TaskList` (Tâches, Aujourd'hui, projets) et `HabitChecklist` (Aujourd'hui, Journal) s'en servent pour leur case.

## Les autres boutons, et les changements de page

Demande d'Alex ensuite : « applique aux autres boutons, ceux pour changer de page aussi ».

- **Tous les boutons passant par `useAction`** (162 fichiers) : `busy` reste vrai jusqu'à l'affichage de la page
  relue (`useTransition` autour de `router.refresh()`). Avant, le bouton redevenait actif dès l'écriture finie,
  alors que l'écran ne montrait encore rien : un temps mort où l'on ne savait pas si le clic avait pris. Le bouton
  reste maintenant grisé jusqu'à ce que le résultat soit à l'écran. `writing` ne couvre que l'écriture : les cases
  à réponse immédiate s'en servent, pour se cocher à la suite sans attendre.
- **Changer de page** (`src/components/shell/intended-path.ts`) : le repère du menu (latéral, barre du téléphone,
  onglets du module) passe sur la page cliquée au moment du clic, avant que le serveur n'ait répondu. L'intention
  ne vaut que depuis la page où le clic a eu lieu et s'efface seule après 8 s si la page n'arrive pas. Le mode
  concentration ne cache le menu qu'une fois la page vraiment arrivée.

Ce qui n'est pas fait, et pourquoi : afficher la page elle-même avant la réponse du serveur. Les deux moyens ont
été mesurés le 25/12 et retirés (notes D : l'écran d'attente retarde les chargements complets, le cache de trente
secondes ouvre une page périmée hors ligne). Le contenu d'une page arrive donc toujours au rythme du serveur ; ce
qui change, c'est que le clic se voit tout de suite.

## Ajouts, retraits et lignes qui partent (26/12)

- **Courses** : un article ajouté apparaît dans son rayon au clic (case grisée tant que le serveur ne l'a pas
  rendu), le formulaire se vide ; un article retiré disparaît au clic. Un refus retire l'article, remet la saisie
  et affiche le message. Les cases se cochent à la suite (`writing`), ce qui compte en mode magasin.
- **Saisie rapide d'une tâche** : le champ se vide au clic, on peut taper la suivante ; un refus remet le texte
  (si rien n'a été retapé). La tâche elle-même apparaît avec la page relue : le serveur seul sait où elle se range
  (date, casquette).
- **« Traité » (mails d'À traiter), « Ignorer » (Slack), écarter une remarque** : la ligne part au clic
  (`use-leaving-row.ts`, `[data-leaving]`). Le bouton vit dans une ligne rendue par le serveur : il la marque
  cachée et retire la marque dès que l'action est finie ; si le serveur a gardé la ligne ou refusé, elle revient
  avec son message.

## À savoir

- Une tâche répétée cochée s'affiche faite un instant, puis revient avec sa prochaine date : c'est ce que le serveur
  répond, comme avant.
- Pour un nouveau bouton à bascule : même geste (`choose`, puis `undo` si `run` rend faux).

## Tests

- Unitaires (`use-instant`) : valeurs cumulées, nouvelle liste qui fait foi, échec.
- Unitaires (`intended-path`) : clic ordinaire, nouvel onglet, téléchargement, autre site, page déjà affichée.
- Bout en bout (`lot-2`) : « Ignorer » un message Slack, écriture retenue, la ligne est déjà partie.
- Bout en bout (`cases-immediates`, service worker coupé pour que les requêtes retenues le soient vraiment : article
  ajouté puis retiré avant la réponse, ajout refusé, saisie rapide vidée puis remise) et : la réponse du serveur est retenue, la case est déjà cochée ; un refus (409) la
  remet décochée avec le message ; la relecture d'Agenda est retenue, le repère du menu y est déjà ; un bouton
  « Retirer » reste grisé tant que la page relue n'est pas affichée.

## Reste

Les boutons des mails (liste et lecture), des messages et des fenêtres de projet attendent toujours la relecture :
le bouton le dit, la ligne ne bouge pas avant. À passer un à un à `useInstant` ou `useLeavingRow`.
