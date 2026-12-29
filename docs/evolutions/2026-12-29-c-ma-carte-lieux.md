# 2026-12-29 — C — « Ma carte », étape 3 : la vue Lieux et « Voir leurs liens »

Troisième et dernière étape de la maquette validée le 29/12.

## Ce qui change pour Alex

- La vue **Lieux** a la même forme que la vue Liens : la carte et la liste à gauche, un volet à droite.
- Sans ville choisie, le volet dit **là où tu connais du monde** : le prochain voyage dont la ville abrite quelqu'un du carnet, puis les villes les plus peuplées.
- Choisir une ville (sur la carte, dans la liste ou dans le volet) pose sa **fiche** dans le volet : qui y vit ou y travaille, « Ouvrir dans Google Maps », et **Voir leurs liens**.
- « Voir leurs liens » ouvre la vue Liens avec ces personnes allumées ; « Retour à la vue Lieux » ramène à la carte des adresses.

## Choix

- Aucune donnée nouvelle, aucune migration : adresses actuelles du carnet (`contactsMap`), voyages existants (`listTrips`, `contactsForDestinations`).
- Google Maps ne reçoit que la ville et le pays, jamais une rue ni un nom, et seulement si Alex clique.
- Le voyage n'est montré que pour la **même ville** ; rien n'est supposé de la présence des personnes aux dates. Module Voyages éteint : rien n'en est lu.
- La ville de « Voir leurs liens » passe par l'adresse de la page ; sa clé est relue dans le carnet, une clé inconnue n'allume rien.
- Une ville sans coordonnées connues a aussi sa fiche (« pas encore sur la carte »).
- `destinationPlace` quitte la page d'un voyage pour `travel/countries.ts` : une seule lecture de « Ville, Pays ».

## Limites

- Jamais vue avec le vrai carnet, ni avec le fond de carte posé (la machine de test n'a pas la carte hors ligne ; la liste dit la même chose).
- Non repris de la maquette : les villes « Plus loin » dessinées en marge et la couleur des points par dernier échange.
- Refusés par Alex et donc absents : « Autour de moi », « Sur ta route », temps de trajet.
