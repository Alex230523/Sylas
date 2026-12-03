# Lot 09 — Maison connectée et Streameo

- **Branche** : `lot-09-maison-streameo` (partie de `lot-08-inventaire` : la pull request se fusionne **après** celles des lots 05 à 08)
- **Livré le** : 3 décembre 2026, pour recette
- **Module** : Maison connectée et Streameo (difficulté 3/5, urgence 1/5) — le dernier lot du plan directeur
- **Plan directeur** : « Home Assistant (scènes, mode absence) et Streameo (profils, reprise de lecture) ». Sources : Home Assistant, Streameo, Voyages, Mails.
- **Choix d'Alex au démarrage** : **installer Home Assistant sur le NAS** ; pour Streameo, **un contrat** que Streameo implémentera ; pour le mode absence, **SYLAS propose, Alex valide** ; pilotage de **tous les appareils** (serrures et alarme exclues).

## Périmètre livré

| Fonction                                                                                | Où dans le code                                                                                                 | Où dans l'interface                       |
| --------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- | ----------------------------------------- |
| Home Assistant sur le NAS (profil « maison », Caddy :8040), sauvegardé                  | `deploy/compose.yaml`, `deploy/Caddyfile`, `deploy/backup/backup.sh`, `restore-homeassistant.sh`                | Runbook « Installer Home Assistant »      |
| Brancher Home Assistant (jeton essayé, chiffré), copie des appareils par pièce          | `src/connectors/home-accounts.ts`, `home-assistant.ts`, `home-assistant/api.ts`, `src/domains/home/entities.ts` | Réglages › Maison                         |
| Appareils par pièce : allumer, luminosité, consigne, volets, lecteurs, scènes, épingles | `runHomeService` (`home-accounts.ts`), `checkServiceCall` (`src/domains/home/format.ts`)                        | Maison                                    |
| Serrures, alarme et portes motorisées : lues, jamais pilotées                           | `controlRefusal`, `FORBIDDEN_DOMAINS`, `PROTECTED_COVER_CLASSES` (`format.ts`)                                  | Maison                                    |
| Contrat Streameo v1 : Streameo envoie ses lectures (jeton « streameo »)                 | `packages/contrat-sylas/streameo.ts`, `STREAMEO.md`, `src/app/api/capture/streameo/route.ts`                    | Réglages › Raccourcis et jetons, Streameo |
| Profils, reprise de lecture, historique, chiffres de l'année                            | `src/domains/streameo/watch.ts`, `format.ts`                                                                    | Streameo, cockpit                         |
| Films vus au Hall of Fame : récap, objectif « Films vus », trophées « Cinéphile »       | `recap.ts`, `goals.ts`, `trophies.ts` (`src/domains/halloffame`), `trophySweep`                                 | Hall of Fame                              |
| « Soirée Streameo » : scène le soir quand un film commence, scène de fin                | `movieEvening` (`src/automations/home-reminders.ts`)                                                            | Automatisations, Réglages › Maison        |
| « Mode absence » : proposition, plan validé, réponses programmées, scènes, annulation   | `src/domains/home/away.ts`, `awayMode`, `src/connectors/mail-auto-reply.ts`, `home-away.ts`                     | Assistant › À valider, Maison             |

## Décisions prises dans ce lot

- [ADR 0035](../decisions/0035-maison-et-streameo.md) — Home Assistant 2026.11.3 sur le réseau Docker (pas `host`) ; copie relue toutes les 5 minutes, sans personnes, traqueurs ni caméras ; liste fermée de domaines, services et paramètres, **jamais serrure, alarme ni porte motorisée** ; Streameo **pousse** ses événements (idempotents) ; mode absence = proposition, puis plan exécuté par la règle selon les dates ; réponse automatique **programmée** ; nouvelles portées OAuth notées, Outlook renouvelé avec ses seules portées accordées.

## Modèle de données

- **0025_maison_streameo** : `home_entities`, `home_settings`, `home_away_plans`, `media_profiles`, `media_watch`, `media_finishes`, `media_events_seen`, `media_settings` ; portée de jeton `streameo` ; mesure d'objectif `films`.
- Nouvelle proposition : `set_away_mode`.
- Nouveaux événements : `home.synced`, `home.action`, `home.favorite_changed`, `home.away_planned`, `home.away_reply_set`, `home.away_scene_applied`, `home.away_cancelled`, `media.playback_started`, `media.playback_finished`, `media.watch_forgotten`.
- Nouvelles actions d'audit : `home.connected`, `home.disconnected`, `home.settings_saved`, `home.away_cancelled`, `media.settings_saved`, `media.watch_forgotten`.
- Deux règles au centre d'automatisations (43 au total) : « Soirée Streameo », « Mode absence » ; « Trophées automatiques » écoute aussi les films finis. Aucune ne demande Claude.
- Corrigé au passage : le tableau des modules du cockpit ne montrait plus que les lots 0 à 2 une fois tous les lots livrés.

Détail par table : [ARCHITECTURE.md](../ARCHITECTURE.md#modèle-de-données-lot-09), [src/domains/home/README.md](../../src/domains/home/README.md), [src/domains/streameo/README.md](../../src/domains/streameo/README.md).

## Nouvelles dépendances

Aucun paquet npm. Une image Docker : `ghcr.io/home-assistant/home-assistant:2026.11.3` (profil « maison », Apache 2.0).

## Mise à jour sur le NAS

Dans le dossier `deploy/` du NAS, après la fusion (lots 05 à 08 d'abord) et `git pull` :

1. `docker compose build` puis `docker compose up -d` (migration 0025 ; nouvelle image de sauvegarde).
2. Home Assistant : [installer-home-assistant.md](../runbooks/installer-home-assistant.md) (profil « maison », `trusted_proxies`, compte, pièces et scènes, jeton de SYLAS, Réglages › Maison).
3. Réponse automatique des voyages : ajouter les portées aux applications Google et Microsoft et reconnecter les boîtes ([installer-home-assistant.md](../runbooks/installer-home-assistant.md#5-la-réponse-automatique-des-voyages)).
4. Streameo, quand il saura envoyer : [brancher-streameo.md](../runbooks/brancher-streameo.md).

## Ce qui n'est volontairement pas dans ce lot

- **Ouvrir la porte, désarmer l'alarme, ouvrir le garage depuis SYLAS** : application Home Assistant seulement.
- **Streameo lui-même** : son code reste à écrire, à partir du contrat et du prompt de `STREAMEO.md`.
- **Courbes des capteurs** : Home Assistant les montre déjà.
- **Commande vocale de la maison** par l'assistant : l'assistant n'a pas d'outil d'action sur la maison.

## Limites connues

- Sans `network_mode: host`, les appareils découverts par diffusion (mDNS, HomeKit) s'ajoutent par leur adresse.
- Une scène ou un script fait ce qu'Alex y a mis dans Home Assistant : SYLAS ne regarde pas dedans.
- La « soirée » dépend de l'envoi de Streameo : sans lui (ou hors 17 h – 5 h), les lumières ne bougent pas.
- Si les dates d'un voyage changent après la validation du mode absence, annuler et laisser SYLAS reproposer.

## Recette

Liste complète : [VERIFICATION-09.md](../recette/VERIFICATION-09.md).
