# 2026-12-26 — A — Mails : un geste se voit tout de suite

Suite de l'audit de vitesse (notes du 25/12, G) : après les cases, les ajouts et les lignes d'Aujourd'hui, les mails.
Rien ne change à l'écran, sauf que la ligne répond au clic.

## Ce qui change

- **Liste des conversations** (`conversation-list.tsx`) : marquer lu ou non lu, marquer important ou le retirer se
  voient au clic (repère, étoile, libellé du bouton). Corbeille, spam, restaurer et « ce n'est pas du spam » font
  partir la ligne au clic ; archiver aussi, dans la boîte et « À traiter » seulement (ailleurs une conversation
  archivée reste affichée : on attend le serveur). Vaut pour une ligne, pour la sélection et pour « tous les
  résultats ». `instantPatch` dit ce que chaque geste montre.
- Les gestes s'enchaînent sans attendre la relecture de la page (`writing`).
- **Fil ouvert** (`conversation-actions.tsx`) : « Important » et « Marquer lu / non lu » répondent au clic.
- Un refus du serveur défait le geste et affiche le message ; la liste relue fait toujours foi dès qu'elle arrive
  (`useInstant`).

## Une écriture ne se perd plus en quittant la page

Depuis que l'écran montre le résultat au clic, on peut fermer l'onglet ou recharger avant la réponse du serveur :
l'écriture était alors abandonnée en route. `api()` envoie maintenant les petites écritures (corps de 8 Ko au plus)
avec `keepalive` : le navigateur les mène au bout même si la page se ferme. Vaut pour tous les boutons, pas
seulement les mails.

## À savoir pour les tests

Une ligne qui part ne prouve plus que la base est écrite : après un geste à réponse immédiate, lire la base avec
`expect.poll` (trois vérifications des parcours `v7-mails-gestion` et `v7-mails-regles` corrigées ainsi).

## Pas changé

Archiver et Corbeille depuis le fil ouvert, la mise en attente, les outils d'expéditeur, les suivis : leur résultat
dépend de ce que le serveur décide (fil suivant, date de retour, règle créée). Le bouton reste grisé jusqu'au
résultat, comme tous les boutons depuis le 25/12.

## Tests

- Unitaire (`saisie-et-erreurs`) : `keepalive` sur une petite écriture, pas sur une lecture ni un gros corps.
- Unitaires (`mails-conversations`) : `instantPatch` pour chaque geste, archiver selon la vue.
- Bout en bout (`v7-mails`) : l'écriture est retenue ; lu se voit alors que la base dit encore non lu ; important
  refusé (409) s'allume puis revient avec le message ; « Important » du fil ouvert ; archiver fait partir la ligne.
