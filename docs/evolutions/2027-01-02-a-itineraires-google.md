# Agenda › Trajets et lieux, lot 2 : itinéraires Google, avec une clé branchée par Alex et un quota

Date : 02/01/2027. Branche : `claude/itineraires-google`. Décision : [ADR 0086](../decisions/0086-itineraires-google-avec-quota.md).

## Ce qui change

- Panneau **Itinéraires Google** dans Agenda › Trajets et lieux.
- **Brancher Google** : une clé de l'API Routes et un quota mensuel (300 proposé, 9 000 au plus). La clé est essayée, puis gardée chiffrée.
- **Demander à Google** la durée et la distance d'un trajet entre deux lieux qui ont une adresse : transports en commun, vélo, à pied, voiture (sans trafic en direct).
- Estimation gardée trente jours ; compteur des appels du mois ; au quota, plus aucun appel.
- **Débrancher** efface la clé.

## Ce qui part chez Google

Les deux adresses du trajet demandé et le moyen de transport. Rien sans clé branchée, rien sans demande d'Alex, rien par une IA.

## Base et réglage

- Migration `202701020048_itineraires_google` : tables `route_settings`, `route_calls`, `route_estimates`.
- `SYLAS_GOOGLE_ROUTES_URL` : adresse de l'API (par défaut celle de Google) ; `off` coupe tout.

## Vérifié

- Unitaires : distance, adresse de l'API, quota sous le palier gratuit.
- Intégration : `tests/integration/itineraires-google.integration.ts`, contre une fausse API (clé refusée non gardée, clé chiffrée, estimation gardée, quota, panne, aucun itinéraire, événements sans contenu, débranchement).
- Bout en bout : projet `agenda-trajets`, second parcours (brancher, estimer, quota, débrancher, axe).

## Non vérifié

- Aucun appel à la vraie API de Google : la forme de la requête suit la documentation de Google relue le 2 janvier 2027, la réponse réelle n'a pas été vue.

## Reste (lots suivants)

- Heure de départ dans l'Agenda et sur Aujourd'hui, avec notification (lira les durées apprises, puis ces estimations).
- Liens : adresse d'un contact, vélo et marche reçus du sport, météo, voiture et coûts.
