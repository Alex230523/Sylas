# 0085 — Trajets et lieux : dans l'Agenda, mesurés par l'iPhone, Google plus tard

- **Date** : 2027-01-01
- **Statut** : Acceptée (réponses d'Alex du 1er janvier 2027 : « Créer un onglet trajet et lieux et intégrer le truc SNCB pour que ça ait du sens », « SNCB plus dans Voyages mais toute cette nouvelle fonctionnalité dans Agenda », « ça doit vraiment se faire tout le temps, j'ai pas envie d'y penser »)

## Contexte

SYLAS ne connaissait des déplacements d'Alex que ses trains : un panneau « Trains (SNCB) » dans Voyages. Alex se déplace surtout en transports en commun, à vélo et à pied, et plus souvent en voiture cette année. Il veut que SYLAS connaisse ses trajets fréquents, retienne leur durée réelle, et s'en serve pour son agenda.

## Décision

- **Un onglet « Trajets et lieux » dans l'Agenda** (`/agenda/trajets`). Les trains habituels y déménagent : Voyages garde les voyages, l'Agenda garde le quotidien. Les actions et les adresses d'API des trains ne changent pas.
- **Des lieux fréquents** (domicile, travail, salle, club…) : un nom, un genre, une adresse facultative. Trente au plus.
- **La mesure vient de l'iPhone, sans geste d'Alex** : une automatisation de Raccourcis par lieu (« Arrivée », « Départ », exécution immédiate) appelle `POST /api/capture/trajets` avec un jeton de portée « trajets ». Un départ d'un lieu suivi d'une arrivée dans un autre fait un trajet, avec sa durée.
- **SYLAS ne reçoit aucune position** : seulement le nom d'un lieu qu'Alex a créé, et l'heure de réception. Pas de suivi en continu.
- **La durée habituelle** d'un trajet est la médiane des douze derniers, à partir de trois trajets ; l'aller et le retour sont séparés, et chaque moyen de transport a sa ligne.
- **Rien ne sort de SYLAS dans ce lot.** Les itinéraires de Google (porte à porte, trafic) viendront par un connecteur qu'Alex branche lui-même, avec un quota : Alex a accepté d'y envoyer ses adresses.

## Conséquences

- Aucune dépense : le budget de 10 € par mois n'est pas touché.
- Un signal manqué par l'iPhone (zone quittée sans réseau) ne fait pas de trajet : mieux vaut un trajet absent qu'une durée fausse. Un trajet de plus de quatre heures ou de moins d'une minute est ignoré ; un trajet faussé par un arrêt en route se retire à la main.
- Le moyen de transport n'est pas deviné : Alex le choisit sur le trajet. Le deviner (vélo reçu d'Apple Santé, voiture par CarPlay) est pour un lot suivant.
- Les événements disent ce qui a changé (`calendar.place_changed`, `calendar.commute_changed`), jamais un nom, une adresse ni une heure.
- Une IA peut dire comment un trajet a été fait ; créer, modifier ou retirer un lieu, et retirer un trajet, demandent la validation d'Alex.

## Options écartées

- **Suivre la position en continu** (application de suivi, historique de Google) : précis, mais un suivi permanent qu'Alex n'a pas demandé, et une donnée très sensible à garder.
- **Demander à Google tout de suite** : utile pour estimer un trajet jamais fait, mais un compte payant à créer et des adresses qui sortent ; la mesure réelle d'abord.
- **Laisser les trains dans Voyages** : deux endroits pour les déplacements du quotidien.
