# Agenda › Trajets et lieux, lot 1 : lieux fréquents, trajets mesurés par l'iPhone, trains déplacés

Date : 01/01/2027. Branche : `claude/trajets-et-lieux`. Décision : [ADR 0085](../decisions/0085-trajets-et-lieux-dans-agenda.md).

Demande d'Alex : « Le truc SNCB tout seul un peu nul… SYLAS apprend mes habitudes, retient les durées », puis « SNCB plus dans Voyages mais toute cette nouvelle fonctionnalité dans Agenda ».

## Ce qui change

- **Nouvel onglet de l'Agenda : « Trajets et lieux »** (`/agenda/trajets`).
- **Lieux fréquents** : ajouter (fenêtre « + Ajouter un lieu »), modifier, retirer. Nom, genre, adresse facultative.
- **Trajets mesurés** : l'iPhone signale « je pars » et « j'arrive » (`POST /api/capture/trajets`, jeton de portée « Trajets »). Un départ puis une arrivée ailleurs font un trajet. Pas à pas : [raccourci-trajets.md](../runbooks/raccourci-trajets.md).
- **Durées apprises** : par trajet et par moyen de transport, « d'habitude 24 min (de 21 min à 31 min) » à partir de trois trajets.
- **Les trains (SNCB) quittent Voyages** pour cet onglet. Aujourd'hui y renvoie. Rien d'autre ne change pour les trains.

## Ce qui ne change pas

- Rien ne sort de SYLAS (hors la lecture d'iRail, déjà là). Aucune position n'est reçue ni gardée.
- Actions et adresses d'API des trains (`travel.train_route.*`, `/api/voyages/trains`).

## Base

Migration `202701012131_trajets_et_lieux` : tables `frequent_places`, `place_signals`, `commutes` ; portée de jeton `trajets`.

## Vérifié

- Unitaires : `tests/unit/commute-format.test.ts` (durées, habitude, séparation par sens et par moyen), plan du site.
- Intégration : `tests/integration/trajets-et-lieux.integration.ts` (lieux, signaux, cas sans trajet, jeton, habitude).
- Bout en bout : projet `agenda-trajets` (onglet, deux lieux, un trajet mesuré, moyen de transport, téléphone, axe) ; `lot-06` (les trains à leur nouvelle place).

## Reste (lots suivants)

- Connecteur d'itinéraires Google, avec quota, branché par Alex.
- Heure de départ dans l'Agenda et sur Aujourd'hui, avec notification.
- Liens : adresse d'un contact, vélo et marche reçus du sport, météo, voiture et coûts.
