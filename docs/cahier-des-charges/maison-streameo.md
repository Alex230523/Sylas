# Maison connectée et Streameo

| Lot | Difficulté | Urgence | État                       | Identifiant       |
| --- | ---------- | ------- | -------------------------- | ----------------- |
| 9   | 3/5        | 1/5     | Livré, en recette (lot 09) | `maison-streameo` |

Home Assistant pour la maison, et Streameo, la plateforme vidéo d'Alex.

## Fonctionnalités

- Appareils, scènes et automatisations Home Assistant. — **Livré** ([ADR 0035](../decisions/0035-maison-et-streameo.md)) : Home Assistant sur le NAS (profil « maison ») ; appareils par pièce (lumières et luminosité, prises, chauffage et consigne, volets, lecteurs, aspirateurs…), scènes et scripts à lancer, automatisations à activer ou couper, capteurs lus, épinglés en tête. Serrures, alarme et portes motorisées : lues, jamais pilotées. Depuis le 9 décembre 2026, un compteur (kWh, W, L, m³) se relie à l'électricité ou à l'eau d'une partie du Homestead en deux choix (« Relier au plan ») ; ajouter un appareil : [ajouter-un-appareil-connecte.md](../runbooks/ajouter-un-appareil-connecte.md).
- Mode absence pendant un voyage. — **Livré** : proposé trois jours avant le départ, validé par Alex : scène d'absence au départ, scène du retour le dernier jour, réponse automatique des boîtes choisies programmée sur les dates du voyage ; annulable.
- Streameo : profils, reprise de lecture, historique. — **Livré** : contrat Streameo v1 (Streameo envoie ses lectures avec un jeton de portée « streameo ») ; reprise, historique par profil, chiffres de l'année ; films vus au Hall of Fame.

- Lot 20 : l'historique Netflix, tiré de l'export RGPD (ViewingActivity.csv déposé dans Réglages › Exports). Les séances sont additionnées par titre : un film compte comme vu à partir de 45 minutes, un épisode à partir de 15 ; bandes-annonces et aperçus ignorés. Profil « Netflix · … », une fiche « finie » par titre, jamais dans la reprise ; un titre déjà importé ne l'est pas deux fois. — **Livré**.

## Données et connecteurs

Home Assistant (API REST, jeton longue durée), Streameo (contrat Streameo v1, `packages/contrat-sylas/STREAMEO.md`), Voyages (dates), Mails (réponse automatique Gmail et Outlook).

## Automatisations

| Automatisation  | Déclencheur → résultat                                                                                                | Lot | État  |
| --------------- | --------------------------------------------------------------------------------------------------------------------- | --- | ----- |
| Soirée Streameo | Film lancé sur Streameo → lumières tamisées par Home Assistant ; film terminé → ajouté à l'historique et aux trophées | 9   | Livré |
| Mode absence    | Voyage en cours → maison en mode absence, réponse automatique de mail proposée                                        | 9   | Livré |

La soirée ne tamise qu'entre 17 h et 5 h, pour un film lancé à l'instant, et seulement si Alex a choisi la scène. Le mode absence ne fait rien sans la validation d'Alex. Aucune ne demande Claude.

- Plan unique 03 : Maison montre « Le foyer » — les rendez-vous Foyer des 14 jours (calendrier « Ménage ») et les tâches du foyer, avec la liste de courses. Une tâche du foyer replanifiée garde un seul créneau, déplacé.

## Liens avec les autres modules

Voyages (dates du mode absence), Mails (réponse automatique), Hall of Fame (films vus : récap, objectif, trophées), Assistant (proposition à valider), Cockpit (lumières, ouvertures, reprise, absence).

Lot 16 — espace « Maison » des proches : lumières, prises, ventilateurs, chauffage, volets et lecteurs, pièce par pièce, avec la température ; en écriture, ils les pilotent. Jamais les serrures, l'alarme, les portes, les fenêtres, la présence, les scènes ni les scripts.

Lot 16 — espace « Streameo » des proches : Alex relie un profil de Streameo à un proche (Réglages › Proches) ; le proche voit la reprise et l'historique de ce profil, et peut en oublier une lecture. Jamais les profils d'Alex ni des autres.

## Points ouverts

- Garder deux baies du NAS libres pour les vidéos de Streameo.
- Streameo lui-même reste à écrire : son agent de code part de `packages/contrat-sylas/STREAMEO.md`.
- Historique limité aux capteurs d'ambiance choisis par Alex ([ADR 0059](../decisions/0059-historique-des-capteurs.md), [évolution](../evolutions/2026-12-24-f-historique-des-capteurs.md)) : un relevé toutes les 5 minutes, moyenne du jour en courbe, durée de garde réglable — **En revue**. Les autres capteurs gardent leurs courbes dans Home Assistant. Pas de seuil ni d'alerte.

## Contrat du module

Détail technique : [src/domains/home/README.md](../../src/domains/home/README.md) et [src/domains/streameo/README.md](../../src/domains/streameo/README.md).

- **Tables** (migration 0025) : `home_entities`, `home_settings`, `home_away_plans`, `media_profiles`, `media_watch`, `media_finishes`, `media_events_seen`, `media_settings` ; portée de jeton `streameo` ; mesure d'objectif `films`.
- **Événements émis** : `home.synced`, `home.action`, `home.favorite_changed`, `home.away_planned`, `home.away_reply_set`, `home.away_scene_applied`, `home.away_cancelled`, `media.playback_started`, `media.playback_finished`, `media.watch_forgotten`.
- **Événements écoutés** : `media.playback_started` et `media.playback_finished` (« Soirée Streameo », trophées), `home.away_planned` (« Mode absence »).
- **Écrans** : `/maison`, `/streameo`, `/reglages/maison`, `/reglages/streameo`, panneau « Maison et Streameo » du cockpit.
- **Routes** : `/api/maison/home-assistant`, `/api/maison/relire`, `/api/maison/action`, `/api/maison/favori`, `/api/maison/reglages`, `/api/maison/absence/[tripId]`, `/api/streameo/reglages`, `/api/streameo/lectures/[id]`, `/api/capture/streameo` (jeton).
- **Tests** : `tests/unit/maison-streameo.test.ts`, `tests/integration/maison-streameo.integration.ts`, parcours E2E « lot-9 » (faux Home Assistant : `tests/support/fake-home-assistant.ts`).
