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

## À savoir

- Une tâche répétée cochée s'affiche faite un instant, puis revient avec sa prochaine date : c'est ce que le serveur
  répond, comme avant.
- Pour un nouveau bouton à bascule : même geste (`choose`, puis `undo` si `run` rend faux).

## Tests

- Unitaires (`use-instant`) : valeurs cumulées, nouvelle liste qui fait foi, échec.
- Bout en bout (`cases-immediates`) : la réponse du serveur est retenue, la case est déjà cochée ; un refus (409) la
  remet décochée avec le message.

## Reste

Les autres gestes fréquents attendent encore la relecture (ajouts, « Fait » d'À traiter, boutons des mails) : à
faire dans l'ordre de ceux qu'Alex utilise le plus.
