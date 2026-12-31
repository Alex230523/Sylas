# 31 décembre 2026 (d) — Messages : demander un rattrapage à la relève du Mac

Demande d'Alex (29/12) : « Comment faire si certaines automatisations échouent et je veux quand même envoyer les données ? » Les connecteurs ont leur bouton « Relancer » depuis le 30/12 ; la relève des messages du Mac n'en avait pas. Validé le 31/12.

## Ce qui change

- **Réglages › Messages › Relève automatique : « Demander un rattrapage »**, sur les dernières 24 heures ou les 3 derniers jours. L'écran dit si la demande attend, puis quand la relève l'a reçue.
- **Connecteurs › Ce qui n'est pas passé** : la ligne « Messages du Mac » renvoie à ce bouton.
- **Relève 2.4** (`mac/messages/automatique/agent.py`) : elle reçoit la demande avec la vérification de son jeton, à chaque passage, et recule son curseur — 72 heures au plus, jamais avant le début de la relève, valeur inattendue ignorée. `releve.py` ne change pas.

Pourquoi une demande et pas une relance : SYLAS ne peut pas aller chercher sur le Mac, c'est le Mac qui envoie. La demande attend son passage (deux minutes au plus, Mac allumé). Rien n'est doublé : un message déjà reçu est reconnu.

## À faire par Alex

Après la mise à jour de SYLAS, sur le Mac : `/usr/bin/python3 -I ~/Sylas/app/mac/messages/automatique/agent.py update`. Tant que la relève est en 2.3, le bouton est remplacé par cette consigne.

## Technique

- Table `message_relay_catchup` (une ligne), migration `202612311342_messages_rattrapage`.
- `src/domains/messages/relay.ts` : `requestCatchup`, `takeCatchup`, `readCatchup`, `relaySupportsCatchup`. Action `messages.relay.catchup` (interdite aux agents), route `POST /api/messages/releve/rattrapage`. `POST /api/capture/messages {check}` répond `rewindHours` une seule fois.
- Événement et audit `messages.catchup_requested` (le nombre d'heures).

## Vérifié

- Python : `mac/messages/automatique/test_agent.py` (`test_rewind`).
- Intégration : `tests/integration/messages-bridge.integration.ts`. Bout en bout : `tests/e2e/messages.spec.ts`.
- Pas essayé avec le vrai Beeper d'Alex ni sur son Mac.
