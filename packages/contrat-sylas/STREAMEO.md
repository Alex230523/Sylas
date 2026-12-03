# Contrat Streameo v1.0

Ce que **Streameo** (la plateforme vidéo d'Alex) envoie à **SYLAS** : ses événements de lecture. SYLAS en tire la reprise de lecture, l'historique par profil, les films vus du Hall of Fame (récap, objectifs, trophées) et la « soirée Streameo » (les lumières de Home Assistant se tamisent quand un film commence le soir).

| Document                                                    | Rôle                                                                  |
| ----------------------------------------------------------- | --------------------------------------------------------------------- |
| [`streameo.ts`](streameo.ts)                                | **Source de vérité** : schémas Zod 4, constantes                      |
| Ce fichier                                                  | Spécification lisible, guide d'implémentation et prompt pour Streameo |
| [ADR 0035](../../docs/decisions/0035-maison-et-streameo.md) | Pourquoi Streameo pousse (et pas SYLAS qui va chercher)               |
| [Runbook](../../docs/runbooks/brancher-streameo.md)         | Le pas à pas d'Alex : jeton, adresse, essai                           |

Si ce fichier et `streameo.ts` divergent, `streameo.ts` a raison.

## En bref

```
  Streameo (NAS ou tailnet)                               SYLAS
  ─────────────────────────                               ─────
  lecture lancée ── POST /api/capture/streameo ─────────► reprise, soirée (scène Home Assistant)
  toutes les 60 s ── … { type: "progress" } ────────────► position
  pause, arrêt   ── … { type: "paused" | "stopped" } ───► position
  fin            ── … { type: "finished" } ─────────────► historique, films vus, trophées
```

- **Une seule route** : `POST <SYLAS>/api/capture/streameo`, en HTTPS (adresse Tailscale de SYLAS).
- **`Authorization: Bearer sylas_cap_…`** : un jeton de portée **« streameo »** créé dans SYLAS (Réglages › Raccourcis et jetons). Il ne permet **que** d'envoyer ces événements ; il ne lit rien. Le garder dans les secrets de Streameo (jamais dans le code ni les journaux).
- Corps JSON : `{ "events": [ … ] }`, **1 à 100** événements, **256 Ko** au plus. **120 envois par minute** au plus.
- Instants en ISO 8601 avec fuseau (`2027-01-10T20:00:00+01:00`), durées et positions en **secondes entières**.

## Un événement

| Champ                   | Type                                                       | Règle                                                                                      |
| ----------------------- | ---------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| `id`                    | texte, 1 à 100                                             | **Unique** (un UUID) : la clé d'idempotence. Renvoyer le même `id` ne fait rien de plus.   |
| `type`                  | `started` · `progress` · `paused` · `stopped` · `finished` | Voir ci-dessous                                                                            |
| `at`                    | instant ISO 8601 avec fuseau                               | **Quand c'est arrivé**, pas quand c'est envoyé                                             |
| `profile.id`            | texte, 1 à 100                                             | Identifiant stable du profil Streameo                                                      |
| `profile.name`          | texte, 1 à 100                                             | Nom affiché du profil                                                                      |
| `media.id`              | texte, 1 à 200                                             | Identifiant stable de la vidéo (un épisode a le sien)                                      |
| `media.kind`            | `movie` · `episode` · `video`                              | Seuls les films (`movie`) comptent pour les trophées et le récap                           |
| `media.title`           | texte, 1 à 300                                             | Titre (pour un épisode : le titre de l'épisode)                                            |
| `media.seriesTitle`     | texte ou absent                                            | Épisode : la série                                                                         |
| `media.season`          | entier 0 à 1000 ou absent                                  | Épisode : la saison                                                                        |
| `media.episode`         | entier 0 à 10000 ou absent                                 | Épisode : le numéro                                                                        |
| `media.year`            | entier 1880 à 2100 ou absent                               | Année de sortie                                                                            |
| `media.durationSeconds` | entier 1 à 172 800 ou absent                               | Durée totale (pour le pourcentage vu)                                                      |
| `media.url`             | adresse http(s) ou absente                                 | Lien vers la vidéo dans Streameo (« Reprendre » dans SYLAS ; ignoré s'il sort de Streameo) |
| `positionSeconds`       | entier 0 à 172 800, 0 par défaut                           | Où en est la lecture                                                                       |

### Quand envoyer quoi

- **`started`** à chaque lancement **et** à chaque reprise après une pause : c'est lui qui déclenche la soirée (seulement s'il arrive dans les 10 minutes).
- **`progress`** une fois par minute pendant la lecture (pas plus : la reprise n'a pas besoin de la seconde près).
- **`paused`** à la pause, **`stopped`** quand le lecteur se ferme avant la fin.
- **`finished`** quand la vidéo est allée au bout (à Streameo de dire si le générique compte) : une fois par visionnage.

### Réponses

| Code         | Corps                                                                                                    | Que faire                                                       |
| ------------ | -------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| 200          | `{ "ok": true, "accepted": 3, "duplicates": 0 }`                                                         | Retirer ces événements de la file                               |
| 400          | `{ "error": "INVALID_INPUT", "message": "envoi hors contrat Streameo (events.0.type : invalid_value)" }` | Bug de Streameo : journaliser, ne pas renvoyer tel quel         |
| 401          | `{ "error": "UNAUTHENTICATED" }`                                                                         | Jeton révoqué ou de mauvaise portée : prévenir l'administrateur |
| 413          | `{ "error": "TOO_LARGE" }`                                                                               | Découper le lot                                                 |
| 429          | `{ "error": "RATE_LIMITED" }`                                                                            | Attendre une minute, puis renvoyer                              |
| 5xx, coupure | —                                                                                                        | Garder en file, renvoyer plus tard (même `id`)                  |

**File d'envoi** : Streameo garde les événements non acceptés et les renvoie (même `id`), dans l'ordre ou non (SYLAS les trie par `at` et ne fait jamais reculer une position avec un événement plus ancien). **Jamais un événement de plus de 30 jours** : SYLAS oublie les identifiants après 30 jours.

## Exemple

```http
POST /api/capture/streameo HTTP/1.1
Host: nas.exemple.ts.net
Authorization: Bearer sylas_cap_…
Content-Type: application/json

{
  "events": [
    {
      "id": "6b0b7f4e-1c1a-4c3e-9a3c-0b8f3f6e2d11",
      "type": "started",
      "at": "2027-01-10T20:31:00+01:00",
      "profile": { "id": "alex", "name": "Alex" },
      "media": {
        "id": "film-42",
        "kind": "movie",
        "title": "Film fictif",
        "year": 2024,
        "durationSeconds": 6120,
        "url": "https://nas.exemple.ts.net:8050/regarder/film-42"
      },
      "positionSeconds": 0
    }
  ]
}
```

## Prompt pour l'agent de code de Streameo

> Streameo doit envoyer ses événements de lecture à SYLAS selon le **contrat Streameo v1.0**. Copie `packages/contrat-sylas/streameo.ts` du dépôt SYLAS tel quel dans Streameo (en tête : « copie de packages/contrat-sylas/streameo.ts v1.0 — ne pas modifier ici ») et valide chaque envoi avec `playbackBatchSchema` avant de l'envoyer. Ajoute : (1) un réglage administrateur « SYLAS » avec l'adresse (`SYLAS_URL`) et le jeton (`SYLAS_STREAMEO_TOKEN`, secret, jamais journalisé ni renvoyé à l'écran) ; (2) une file persistante d'événements (table), alimentée par le lecteur : `started` au lancement et à chaque reprise, `progress` toutes les 60 s de lecture, `paused`, `stopped`, `finished` (une fois par visionnage), chacun avec un UUID et l'instant où il est arrivé ; (3) un envoi en tâche de fond (par lots de 100 au plus, toutes les 10 s quand la file n'est pas vide) qui retire les événements acceptés (200), garde et renvoie plus tard après une coupure, un 429 ou un 5xx, journalise sans renvoyer un 400, prévient l'administrateur sur un 401, et oublie ce qui a plus de 30 jours ; (4) des tests : schéma valide, renvoi après erreur sans doublon, aucun jeton dans les journaux. N'envoie aucune image, aucune donnée de compte au-delà du nom de profil, rien d'autre que ce que le contrat décrit. Si SYLAS n'est pas réglé, Streameo fonctionne normalement et n'envoie rien.
