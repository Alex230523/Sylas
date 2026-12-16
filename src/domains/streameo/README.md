# `src/domains/streameo` — module Streameo (lot 9)

Ce que Streameo, la plateforme vidéo d'Alex, envoie à SYLAS : profils, reprise de lecture, historique, films vus. Cahier des charges : [docs/cahier-des-charges/maison-streameo.md](../../../docs/cahier-des-charges/maison-streameo.md). Contrat : [packages/contrat-sylas/STREAMEO.md](../../../packages/contrat-sylas/STREAMEO.md). Décision : [ADR 0035](../../../docs/decisions/0035-maison-et-streameo.md).

TypeScript pur comme tout le cœur (ADR 0002). La route `POST /api/capture/streameo` (jeton de portée « streameo ») appelle `ingestPlayback`. Le Hall of Fame l'importe (films vus de l'année, paliers de trophées) ; la règle « Soirée Streameo » lit ses événements.

## Fichiers

| Fichier              | Rôle                                                                                                                                                                           | Pur ? |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----- |
| `format.ts`          | Ce qui se reprend, pourcentage, titres (« Série — S1 · É3 : Titre »), durées, paliers de films, lien « Reprendre » sûr, événement « en direct »                                | oui   |
| `shared-streameo.ts` | Lot 16 : l'espace « Streameo » des proches — relier un profil à un proche (`assignProfile`), ce qu'il voit (reprise et historique de ses profils), oublier une de ses lectures | non   |
| `watch.ts`           | Réception d'un lot (idempotente, triée), profils, reprise, historique, films finis sur une période, paliers, chiffres de l'année, « Oublier », réglages                        | non   |

## Tables (migration 0025)

| Table               | Contenu                                                                                                                        |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `media_profiles`    | Profils de Streameo (identifiant, nom)                                                                                         |
| `media_watch`       | Une ligne par profil × vidéo : fiche (titre, série, saison, épisode, durée, lien), position, en cours ou finie, nombre de fois |
| `media_finishes`    | Chaque visionnage fini (historique, récap de l'année)                                                                          |
| `media_events_seen` | Identifiants des événements reçus (doublons), oubliés après 30 jours                                                           |
| `media_settings`    | Une ligne : l'adresse de Streameo (les liens « Reprendre » doivent y mener)                                                    |

Lot 16 (migration 0039) : `media_profiles.member_user_id`, le proche relié à un profil (délié si le proche est retiré).

## Événements

- **Émis** : `media.playback_started` (type de vidéo, en direct ou non), `media.playback_finished` (type, première fois ou non), `media.watch_forgotten`. Jamais un titre ni un profil.
- **Émis (lot 16)** : `member.streameo_profile_assigned` (relié ou non).
- **Audit** : `media.settings_saved`, `media.watch_forgotten`, `members.streameo_profile_assigned`.
- **Écoutés** : aucun.

## Règles

- Un événement déjà reçu (même `id`) est compté « en double » et ignoré ; un lot est traité par date, et une position plus ancienne que la dernière connue ne recule jamais la lecture.
- Seuls les films (`movie`) comptent pour le Hall of Fame ; un film revu compte une fois dans « films vus » et deux fois dans l'historique.
- Aucune image, aucune vidéo, rien d'autre que ce que décrit le contrat ; rien n'est envoyé à Claude.
