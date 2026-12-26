# 0066 — Transcription des vocaux : whisper.cpp sur la machine de SYLAS

- **Date** : 2026-12-26
- **Statut** : Acceptée
- **Étape** : Communication V7, 17B (MSG9)

## Contexte

Un vocal s'écoute dans SYLAS depuis l'étape 12A, mais ne se lit pas : « Rattraper » et le résumé le comptaient comme « non transcrit ». La V7 demande une transcription **locale**, sans aspirer les anciens vocaux, et sans jamais inventer une décision à partir d'un passage incertain. Alex l'a choisie gratuite et locale le 26/12/2026.

L'[ADR 0022](0022-voix-gratuites.md) avait écarté whisper.cpp sur le NAS, parce que trop lent **pour une conversation à voix haute**. Ici rien n'est en direct : un vocal peut attendre quelques dizaines de secondes, et SYLAS tourne aujourd'hui sur le Mac. L'ADR 0022 reste valable pour la voix de l'assistant.

## Décision

- **Moteur** : [whisper.cpp](https://github.com/ggml-org/whisper.cpp) (MIT), profil Docker facultatif « vocaux ». L'image est construite depuis le dépôt officiel, à un **commit précis** (version 1.9.6).
- **Deux conteneurs** : `transcription-modele` a Internet, prend le modèle une fois et vérifie son empreinte ; `transcription` écoute, sur un réseau Docker **sans Internet**, sans port publié, en lecture seule, les sons en mémoire. Seul le worker le joint.
- **Modèle** : MODELE_CHOISI
- **Quand** : dès qu'un vocal demandé par Alex arrive. Jamais un vocal non demandé, jamais une conversation privée ou exclue.
- **Doute** : un passage dont le moteur n'est pas sûr est montré souligné, et n'entre dans aucune demande, décision, promesse ou date. Les génériques que le modèle invente sur un silence sont retirés.
- **Garde** : le texte chiffré reste quand le son s'efface (sept jours) et part avec le message.
- **Pas de service distant** : `SYLAS_TRANSCRIPTION_URL` refuse toute adresse qui n'est pas un conteneur voisin ou la machine elle-même.

## Mesures

MESURES

## Conséquences

- Aucun coût, aucune clé. La première construction compile le moteur (quelques minutes) et télécharge le modèle.
- Environ 1 Go de mémoire tant que le profil tourne ; le processeur est occupé pendant une écoute, en priorité basse.
- Sans le profil, rien ne change : un vocal s'écoute, et l'écran dit qu'il n'est pas transcrit.
- La mise à jour du moteur est manuelle (changer le commit) : Dependabot ne suit que l'image Debian.

## Alternatives écartées

- **Service distant** (OpenAI, Deepgram…) : le son d'un proche sortirait de la machine, et chaque minute se paierait.
- **Image officielle de whisper.cpp** : une étiquette par commit et par architecture, avec les outils de compilation dedans et des droits d'administrateur.
- **Dictée d'Apple sur le Mac** : demande un programme de plus sur le Mac, et disparaît le jour où SYLAS part sur le NAS.
