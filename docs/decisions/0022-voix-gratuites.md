# 0022 — La voix de SYLAS : celle du navigateur sur le Mac, Siri sur l'iPhone

- **Date** : 2026-12-02
- **Statut** : Acceptée
- **Lot** : 02

## Contexte

Le plan directeur veut un SYLAS qui écoute et répond à voix haute : l'orbe s'anime quand il parle, « Dis Siri, SYLAS » sur l'iPhone, plus tard un micro Home Assistant. Le budget de fonctionnement reste sous 30 € par mois. Au démarrage du lot, Alex a choisi les **voix gratuites** plutôt qu'un service payant de reconnaissance et de synthèse.

## Décision

- **Sur le Mac (et tout navigateur)** : la dictée passe par la reconnaissance vocale du navigateur (Web Speech API, `SpeechRecognition`, français de Belgique `fr-BE`), et les réponses sont lues par la synthèse vocale du système (`speechSynthesis`, une voix française du Mac). Le bouton « Dicter » n'apparaît que si le navigateur sait faire ; la lecture à voix haute est un choix gardé dans le navigateur (« Voix : activée / coupée »). L'orbe suit l'échange : écoute, réflexion, parole.
- **Sur l'iPhone** : un Raccourci « SYLAS » (Siri) dicte la question, l'envoie à `POST /api/assistant/siri` avec un jeton de portée « assistant », et fait lire la réponse (`reply`) par Siri ([runbook siri-assistant](../runbooks/siri-assistant.md)).
- Le briefing du matin a un bouton « Écouter » (même synthèse vocale).
- La permission du micro est limitée à SYLAS lui-même (`Permissions-Policy: microphone=(self)`) : un contenu intégré (le corps d'un mail) n'y a jamais accès.

## Conséquences

- Aucun coût, aucune clé de plus, rien à installer sur le NAS.
- **Confidentialité** : la dictée du navigateur n'est pas forcément locale. Chrome envoie l'audio aux serveurs de Google ; Safari utilise la reconnaissance d'Apple (sur l'appareil quand c'est possible, sinon sur ses serveurs) ; Siri, celle d'Apple. Le texte de la question part ensuite vers Claude comme toute question écrite. Pour une question sensible, taper reste possible.
- La qualité des voix dépend du système (voix « améliorées » à télécharger dans Réglages système › Accessibilité › Contenu énoncé).
- La reconnaissance du navigateur s'arrête après une phrase : c'est une dictée, pas une écoute permanente.

## Alternatives écartées

- **Services payants (Whisper, ElevenLabs, voix neuronales dans le cloud)** : meilleure qualité, mais un coût mensuel, une clé de plus et l'audio envoyé à un tiers de plus.
- **Reconnaissance locale sur le NAS (Whisper.cpp)** : 8 Go de RAM et pas de GPU : trop lent pour une conversation, et le NAS ralentirait.
- **Mot d'éveil « SYLAS » toujours à l'écoute** : demande un micro dédié et un traitement local ; prévu avec Home Assistant (lot 9).
