# 2026-12-26 — C — Communication V7, étape 17A : rattraper une conversation

MSG6, choix 27 à 34 ([recette V7](../communication/RECETTE.md)).

## Ce qui change pour Alex

- **« Résumer les N messages non lus »**, au séparateur « Nouveaux messages », à partir de dix.
- **« Rattraper »**, dans chaque conversation : depuis ma dernière lecture, ma dernière réponse, aujourd'hui, cette semaine, ce
  mois ou entre deux dates.
- Quatre rubriques : **Demandes**, **Changements** (« L'heure est passée de 10 h à 11 h. »), **Décisions**, **Dates citées**.
  Chaque ligne cite la phrase et mène au message ; un changement mène aussi à ce qui était dit avant.
- Le **résumé** de Messages dit la même chose sur ses cartes, avec le nombre de demandes et de changements, cliquable.

## Règles

- Des règles sur les phrases, **sans IA** et sans rien enregistrer : tout est relu à l'ouverture. Un message supprimé ou une
  décision écartée disparaît donc de la lecture suivante.
- Une demande adressée à quelqu'un d'autre n'est pas retenue. Sans destinataire dans un groupe : « Posée au groupe ».
- Une réponse règle une demande si elle la cite, ou dans une conversation à deux. Dans un groupe, un simple message ensuite donne
  « à vérifier ».
- Un « vendredi » ambigu reste en toutes lettres. Deux sujets sans mot commun ne se mélangent pas.
- Mode privé ou conversation exclue : rien n'en est tiré.
- Ouvrir « Rattraper » ne marque rien lu. « Marquer lus » s'arrête au dernier message du lot, et prévient si des messages plus
  anciens passeraient lus avec lui. Un message arrivé derrière la fenêtre reste non lu.

## Limites

- Règles écrites sur des phrases fictives, en français surtout : à éprouver sur de vraies conversations.
- Vocaux et photos sans texte : comptés, pas lus. Pas de synthèse rédigée en prose.
- 2 000 messages au plus par période ; l'écran le dit.

## Technique

- `src/domains/engagements/points.ts` (pur), `src/domains/messages/catch-up.ts`,
  `GET /api/messages/fils/:id/rattraper` (lecture seule). Aucune migration, aucune dépendance.
