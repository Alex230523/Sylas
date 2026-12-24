# Atlas — installation guidée du fond de carte (24/12/2026)

Suite de l'atlas ([lots 1 à 9](2026-12-24-e-atlas-pin-traveler.md), fusionnés par la pull request #202). Branche `claude/atlas-fond-de-carte`.

## Pourquoi

La carte des Voyages a besoin d'un fond posé sur la machine. Jusqu'ici, la page disait seulement « pas encore posée » et renvoyait à un pas à pas écrit pour le NAS. Alex ne savait ni où est le dossier, ni s'il avait déjà un fond.

## Ce qui change

- **Réglages › Fond de carte** (`/reglages/carte`) : la page dit où est le dossier (dans Docker, `/carte` est `deploy/data/carte` de la machine ; sur le Mac, `~/Sylas/app/deploy/data/carte`) et ce que SYLAS y trouve, fichier par fichier : le dossier, le fond, les trois polices que le style demande, les quatre fichiers d'icônes. Chaque ligne a son état et, s'il manque quelque chose, le geste à faire.
- **Le fond est lu par son en-tête** (`src/domains/travel/map-setup.ts`, PMTiles version 3, 127 octets) : niveaux de zoom, zone couverte, et la taille que le fichier devrait faire. Un téléchargement interrompu sort en « À refaire » (poids trouvé sur poids attendu) ; un fond régional en « À revoir » ; un autre fichier sous le bon nom ou un fond en images est refusé.
- **Les gestes** sont sur la page, dans l'ordre : le dossier, les polices et les icônes, le fond (avec le poids selon le niveau de zoom et les licences). « Vérifier à nouveau » relit le dossier.
- **Sans NAS** : le Mac suffit. Le pas à pas `carte-sur-le-nas.md` le dit maintenant.
- **Aucune requête cartographique par SYLAS** : la page ne télécharge rien et n'écrit rien dans le dossier. C'est Alex qui télécharge, dans son Terminal.
- La page Carte et Réglages › Photos et carte mènent à la page guidée.

## Tests

- Unitaires `tests/unit/atlas-map-setup.test.ts` (11) : en-tête lu (zoom, zone, taille attendue), fichier trop court, autre format, autre version ; dossier absent ; fond absent ou mal nommé ; téléchargement interrompu ; autre fichier sous le bon nom ; fond en images ; fond régional ; polices et icônes manquantes nommées ; icônes copiées un niveau trop haut.
- Bout en bout : sans dossier, la carte mène à la page guidée, qui dit « À installer » (`atlas-import`) ; avec le fond de test, la page lit le fichier et signale un fond régional (`atlas-carte`).
- L'en-tête a aussi été lu sur un vrai fichier : l'extrait d'exemple de la spécification PMTiles (zoom 0 à 15, zone de quelques kilomètres), reconnu comme régional.

## Limites

- Jamais essayé avec un fond mondial réel : le poids « environ 1 Go au zoom 8 » vient du pas à pas existant, pas d'une mesure faite ici.
- La page ne vérifie que la première plage de chaque police (`0-255.pbf`) : une police copiée à moitié passerait.
- Restent pour l'atlas : couleurs réglables de la carte, statistiques manquantes (capitales, Méditerranée, budget, souvenirs), exports en image, trophée pour un nouveau pays venu d'un import.
