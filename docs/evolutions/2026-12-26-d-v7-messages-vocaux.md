# 2026-12-26 — D — Communication V7, étape 17B : les vocaux se lisent

MSG9 et MSG6 ([recette V7](../communication/RECETTE.md)). Décision : [ADR 0066](../decisions/0066-transcription-locale-des-vocaux.md).

## Ce qui change pour Alex

- Un vocal demandé avec « Écouter » est aussi **écrit**, sur la machine de SYLAS, gratuitement. Ni le son ni le texte n'en sortent.
- « Voir les instants » : chaque passage avec son moment ; un clic y lance la lecture.
- Un passage dont le moteur doute est **souligné** (il ne doute pas toujours quand il se trompe : réécouter avant de s'y fier), et n'est jamais pris pour une demande, une décision, une promesse ou une date.
- « Rattraper », le résumé, les décisions et les engagements lisent les vocaux transcrits et le disent : « d'après un vocal de 0:42, à 0:12 ».
- Galerie › Vocaux › « Chercher » cherche aussi dans ce qui est dit.
- Le son s'efface après sept jours, le texte reste. Il part si le message est supprimé.
- Réglages › Messages › « Transcription des vocaux » : le modèle, combien de vocaux transcrits, en attente, en échec.

À installer une fois : [transcription-des-vocaux.md](../runbooks/transcription-des-vocaux.md). Sans cela, rien ne change.

## Choix

- SYLAS ne demande jamais un vocal pour le transcrire : seulement ceux qu'Alex a voulu écouter.
- Une conversation privée ou exclue n'est pas transcrite, même si elle le devient pendant l'écoute.
- Aucune notification de plus quand le texte arrive.
- Trois essais au plus, dix minutes entre deux ; un moteur arrêté ne compte pas comme un essai.

## Technique

- Migration additive `202612261311_messages_transcriptions.sql` : table `message_transcripts`.
- `src/connectors/transcription/whisper.ts` (client), `src/domains/messages/transcripts.ts` et `transcript-text.ts`, tâche `messages-transcription` du worker, action `messages.transcript.retry` (interdite à une IA et au jeton du Mac).
- `deploy/transcription/`, profil « vocaux », réseau « vocaux » sans Internet ; le worker y est relié en plus de son réseau habituel.
- CI : nouveau contrôle « Transcription locale des vocaux », avec le vrai moteur et le vrai modèle.
- Test des engagements : il échouait quand un texte chiffré contenait par hasard « noa ».
