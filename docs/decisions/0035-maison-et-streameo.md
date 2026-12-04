# 0035 — Maison et Streameo : Home Assistant sur le NAS, rien n'ouvre la maison, Streameo envoie ses lectures

- **Date** : 2026-12-03
- **Statut** : Acceptée
- **Lot** : 09

## Contexte

Le dernier lot du plan directeur relie SYLAS à la maison (Home Assistant) et à Streameo, la plateforme vidéo d'Alex (une sorte de Netflix personnel, vidéos sur le NAS à terme). Le cahier des charges demande les appareils, les scènes et les automatisations de Home Assistant, un mode absence pendant les voyages, et pour Streameo les profils, la reprise de lecture et l'historique ; deux automatisations : « Soirée Streameo » (film lancé → lumières tamisées ; film fini → historique et trophées) et « Mode absence » (voyage en cours → maison en absence, réponse automatique de mail proposée).

Choix d'Alex au démarrage : **installer Home Assistant sur le NAS** ; pour Streameo, qui n'a pas encore de code, **définir le contrat** que Streameo implémentera ; pour le mode absence, **SYLAS propose, Alex valide** ; pour le pilotage, **tous les appareils** (l'option précisait : serrures et alarme exclues).

## Décision

- **Home Assistant** 2026.11.3 tourne sur le NAS (profil Docker « maison », Caddy :8040), sur le réseau Docker ordinaire (pas `network_mode: host`) : rien n'est publié sur le réseau de la maison ; un appareil que Home Assistant ne découvre pas seul s'ajoute par son adresse, et une clé Zigbee ou Z-Wave se donne par `devices`. Sa configuration (sans son historique) entre dans la sauvegarde de la nuit.
- **SYLAS lit Home Assistant par son API REST**, avec un **jeton d'accès longue durée** (essayé avant d'être gardé, chiffré en base). Le connecteur relit toutes les 5 minutes `GET /api/states` et, par un modèle (`POST /api/template`, `area_name`), la pièce de chaque appareil, et remplace une **copie** (`home_entities`) : la page Maison s'affiche sans attendre Home Assistant. Ne sont gardés que les appareils pilotables ou utiles (lumières, prises, chauffage, volets, lecteurs, scènes…, quelques capteurs), avec des attributs bornés : **jamais** `person`, `device_tracker` ni `camera` (positions, images).
- **Pilotage** : chaque geste passe par `runHomeService`, qui vérifie côté serveur l'appareil (connu de la copie), le **domaine** (liste fermée), le **service** (liste par domaine) et ses **paramètres** (schémas bornés). **Les serrures, l'alarme et les portes motorisées (garage, portail, porte) sont lues, jamais pilotées** depuis SYLAS : une erreur, un clic de trop ou une session volée ne doivent pas pouvoir ouvrir la maison. Une action n'est jamais rejouée. Les scènes et scripts font ce qu'Alex y a mis dans Home Assistant.
- **Streameo pousse, SYLAS reçoit** (contrat Streameo v1, `packages/contrat-sylas/streameo.ts`) : contrairement au contrat du méga hub où SYLAS va chercher, la soirée doit réagir à la seconde où le film démarre. Streameo tourne sur le NAS ou le tailnet : rien ne vient d'Internet. Une route, `POST /api/capture/streameo`, un **jeton de portée « streameo »** qui ne permet que d'envoyer, des événements (`started`, `progress`, `paused`, `stopped`, `finished`) avec un **identifiant unique** (renvoyer un lot ne crée pas de doublon), 100 par envoi, 256 Ko, 120 envois par minute. SYLAS en tire les profils, la reprise (vu plus d'une minute, moins de 95 %, depuis moins de 90 jours), l'historique (chaque visionnage fini) et les films vus (récap de l'année, objectif « Films vus », trophées « Cinéphile » à 10, 25, 50… films différents). Un lien « Reprendre » n'est gardé que s'il mène à l'adresse de Streameo réglée par Alex. Aucune image ni vidéo n'est gardée.
- **Soirée Streameo** : un film ou un épisode lancé **en direct** (moins de 10 minutes) entre 17 h et 5 h pose la scène choisie par Alex ; la fin du film pose la scène de fin s'il en a choisi une ; jamais deux fois pour le même film. Sans scène choisie, la règle ne fait rien : choisir la scène est l'accord d'Alex.
- **Mode absence** : trois jours avant un voyage, une **proposition** (`set_away_mode`) dans Assistant › À valider : la scène d'absence au départ, celle du retour le dernier jour, la réponse automatique des boîtes choisies. Valider n'enregistre que le **plan** ; la règle l'exécute ensuite, étape par étape, et note chaque étape faite (une boîte qui refuse est réessayée et signalée, une scène n'est jamais posée deux fois). La réponse automatique est **programmée** sur les dates du voyage (Gmail : `settings/vacation` ; Outlook : `mailboxSettings`), la boîte l'arrête seule au retour. « Annuler » coupe le plan et la réponse, et nomme ce qui reste à couper à la main.
- **Nouvelles portées OAuth** : `gmail.settings.basic` et `MailboxSettings.ReadWrite`. Les portées accordées sont notées à la connexion ; une boîte Outlook branchée avant ce lot se renouvelle avec ses portées d'origine (Microsoft refuse un renouvellement qui demande une portée jamais accordée) et doit être rebranchée une fois pour la réponse automatique.
- Les événements `home.*` et `media.*` ne portent ni nom d'appareil, ni état, ni titre de vidéo. Rien de la maison ni de Streameo n'est envoyé à Claude.

## Conséquences

- Pour ouvrir la porte ou désarmer l'alarme, Alex passe par l'application Home Assistant (aussi derrière Tailscale), jamais par SYLAS.
- Sans `network_mode: host`, certaines intégrations qui découvrent les appareils par diffusion (mDNS, HomeKit) demandent l'adresse à la main ; si un jour il le faut vraiment, le runbook dit comment passer en mode hôte, en connaissance de cause.
- Streameo doit garder une file d'envoi et renvoyer ce qui a échoué (jamais plus vieux que 30 jours) ; SYLAS fait le tri des doublons.
- Deux boîtes mail sont à rebrancher une fois pour la réponse automatique ; le tri et l'envoi des mails continuent sans cela.

## Alternatives écartées

- **SYLAS va chercher chez Streameo toutes les minutes** : une minute de retard sur les lumières, et une requête permanente pour rien la plupart du temps.
- **Jellyfin comme moteur de Streameo dès maintenant** : proposé ; Alex a préféré définir le contrat de son propre Streameo.
- **L'API WebSocket de Home Assistant** (événements en direct) : plus de code et de connexions longues pour un besoin que 5 minutes de copie et la relecture après chaque geste couvrent.
- **Tout piloter, serrures comprises** : refusé par prudence ; la liste fermée de domaines et de services est revue à chaque nouveau besoin.
- **Exécuter le mode absence au moment de la validation** : un plan validé la veille du départ aurait mis la maison en absence trop tôt ; la règle suit les dates.
