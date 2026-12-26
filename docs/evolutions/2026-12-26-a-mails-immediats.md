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

## Pas changé

Archiver et Corbeille depuis le fil ouvert, la mise en attente, les outils d'expéditeur, les suivis : leur résultat
dépend de ce que le serveur décide (fil suivant, date de retour, règle créée). Le bouton reste grisé jusqu'au
résultat, comme tous les boutons depuis le 25/12.

## Tests

- Unitaires (`mails-conversations`) : `instantPatch` pour chaque geste, archiver selon la vue.
- Bout en bout (`v7-mails`) : l'écriture est retenue ; lu se voit alors que la base dit encore non lu ; important
  refusé (409) s'allume puis revient avec le message ; « Important » du fil ouvert ; archiver fait partir la ligne.
