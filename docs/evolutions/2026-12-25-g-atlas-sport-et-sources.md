# Atlas — le sport pendant un voyage et l'état de chaque source (25/12/2026)

Suite de l'atlas. Branche `claude/atlas-sport-sources`.

## Avant d'écrire : ce qui existait déjà

Le prompt demande de raccorder quatre sources « après avoir évalué chaque connecteur existant ». Trois l'étaient déjà :

- **Photos (Immich)** : rattachées au voyage par leurs dates, couverture, lieux tirés des photos (lot 6).
- **Mails** : « Réservation → tout se range » lit un mail de réservation et propose le billet, l'événement d'agenda et le voyage (Hall of Fame).
- **Finances** : la fiche d'un voyage propose les dépenses faites pendant ses dates, à relier d'un clic ; rien n'est relié sans Alex.

Ce lot n'y touche pas. Il ajoute ce qui manquait : le sport, et une vue de l'état des sources.

## Ce qui change (fiche d'un voyage)

- **« Sport pendant le voyage »** : les séances faites entre le premier et le dernier jour — sport, jour, durée, distance, dénivelé, « avec trace » ou « en salle » — et leurs totaux. Chaque séance mène à sa page dans Sport. Le panneau n'apparaît que s'il y a au moins une séance.
- **« Sources de ce voyage »** : sept lignes, toujours dans le même ordre — Pin Traveler, Photos (Immich), Billets et réservations, Dépenses (Finances), Sport, Contacts, Mails. Pour chacune : **Utilisée**, **Disponible**, **Éteinte** ou **Pas branchée**, une phrase qui dit pourquoi, et un lien vers le réglage quand il y a quelque chose à faire.

## Règles

- **Par les dates seulement.** SYLAS ne lit pas la trace d'une séance (elle est chiffrée et dit où Alex dort) : il ne prétend pas que la séance a eu lieu sur place, et le panneau l'écrit. Les jours sont ceux de Bruxelles.
- **Rien n'est écrit** : ni lien entre la séance et le voyage, ni événement.
- **Module Sport éteint : aucune séance n'est lue.** Jamais de fréquence cardiaque ni de calories. Rien de cela ne va à l'assistant.
- Pendant un voyage en cours, la liste s'arrête à aujourd'hui. Un voyage sans dates ou pas encore commencé n'a rien à rapprocher.
- Séances écartées, à confirmer, prévues ou retirées : laissées de côté.

## Comment

- `src/domains/travel/trip-sources.ts` : `tripSport` (lecture), `sportTotals` et `tripSources` (purs), `tripImported`.
- Pas de migration, pas d'action, pas de route, pas de dépendance.

## Ce que ce lot ne fait pas

- Rapprochement par le lieu (trace ou point de départ d'une séance) ; Garmin ; segments estimés entre étapes.
- Le sport dans les statistiques de l'atlas et dans « Mon année ».
- Conversion de devises et remboursements côté dépenses ; proposition de visites oubliées à partir des photos.
