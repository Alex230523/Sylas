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
- **Modèle** : `large-v3-turbo-q5_0` (547 Mio) par défaut : le plus juste dans le bruit. `medium-q5_0` et `small-q5_1` restent possibles par un réglage.
- **Quand** : dès qu'un vocal demandé par Alex arrive. Jamais un vocal non demandé, jamais une conversation privée ou exclue.
- **Doute** : un passage dont le moteur n'est pas sûr (moyenne basse, ou un seul mot sous 0,3) est montré souligné, et n'entre dans aucune demande, décision, promesse ou date. Les génériques que le modèle invente sur un silence sont retirés.
- **Garde** : le texte chiffré reste quand le son s'efface (sept jours) et part avec le message.
- **Pas de service distant** : `SYLAS_TRANSCRIPTION_URL` refuse toute adresse qui n'est pas un conteneur voisin ou la machine elle-même.

## Mesures

Faites le 26/12/2026 dans la CI (4 cœurs AMD, 3 utilisés), avec le vrai moteur et le client de SYLAS. **Uniquement des voix de synthèse** : deux voix claires, les deux mêmes noyées dans un bruit fort, et une voix de robot. Ce n'est ni le Mac d'Alex, ni de vraies personnes.

| Modèle                | Vocal de 17 s | Mémoire | Voix claires                   | Dans le bruit                                      |
| --------------------- | ------------- | ------- | ------------------------------ | -------------------------------------------------- |
| `large-v3-turbo-q5_0` | 56 à 76 s     | 745 Mio | Exact, sauf un prénom une fois | Une voix presque exacte, l'autre fausse            |
| `medium-q5_0`         | 35 à 47 s     | 837 Mio | Exact, sauf « saldi » une fois | Plus d'erreurs                                     |
| `small-q5_1`          | 12 s          | 410 Mio | Un prénom faux                 | Non mesuré ; incompréhensible sur la voix de robot |

- Sur arm64, le type de processeur du Mac d'Alex : 66 s sur une machine de la CI à 4 cœurs, avec la voix de robot. Le Mac lui-même reste à mesurer.
- Le temps est presque le même pour tout vocal de moins de trente secondes : le moteur travaille par tranches de trente secondes, et une fois de plus pour reconnaître la langue.
- **Le modèle se trompe en étant sûr de lui.** La moyenne d'un passage ne révélait presque rien ; le mot le plus faible, si. Avec le seuil retenu, sept des dix passages faux de `large-v3-turbo` sont signalés, et aucun passage juste. Les trois autres (« c'est lui » pour « c'est Lou ») ne se voient pas : d'où « réécoute-le avant de t'y fier » dans l'écran.
- Le moteur coupe parfois un passage au milieu d'un mot (« sam », « edi ») : SYLAS les recolle.
- Huit secondes de bruit seul : aucun texte inventé.
- Le conteneur n'atteint pas Internet, ne garde aucun son et n'écrit pas le texte dans ses journaux : vérifié à chaque passage de la CI.

## Conséquences

- Aucun coût, aucune clé. La première construction compile le moteur (quelques minutes) et télécharge le modèle.
- Environ 1 Go de mémoire tant que le profil tourne ; le processeur est occupé pendant une écoute, en priorité basse.
- Sans le profil, rien ne change : un vocal s'écoute, et l'écran dit qu'il n'est pas transcrit.
- La mise à jour du moteur est manuelle (changer le commit) : Dependabot ne suit que l'image Debian.

## Alternatives écartées

- **Service distant** (OpenAI, Deepgram…) : le son d'un proche sortirait de la machine, et chaque minute se paierait.
- **Image officielle de whisper.cpp** : une étiquette par commit et par architecture, avec les outils de compilation dedans et des droits d'administrateur.
- **Dictée d'Apple sur le Mac** : demande un programme de plus sur le Mac, et disparaît le jour où SYLAS part sur le NAS.
