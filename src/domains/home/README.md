# `src/domains/home` — module Maison (lot 9)

La maison connectée : la copie des appareils de Home Assistant, les réglages des règles, les modes absence des voyages. Cahier des charges : [docs/cahier-des-charges/maison-streameo.md](../../../docs/cahier-des-charges/maison-streameo.md). Décision : [ADR 0035](../../../docs/decisions/0035-maison-et-streameo.md).

TypeScript pur comme tout le cœur (ADR 0002). Le module ne parle pas lui-même à Home Assistant : la lecture est le connecteur `src/connectors/home-assistant.ts`, les gestes partent de `src/connectors/home-accounts.ts` (`runHomeService`, qui appelle `checkServiceCall` d'ici), la réponse automatique de `src/connectors/mail-auto-reply.ts`. Les règles sont dans `src/automations/home-reminders.ts`. L'Assistant l'importe pour la proposition `set_away_mode`.

## Fichiers

| Fichier             | Rôle                                                                                                                                                                                                                                                                                                                                     | Pur ? |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----- |
| `format.ts`         | Ce qui est gardé (`keepEntity`, attributs bornés), ce qui se pilote (`CONTROL`, `controlRefusal`), les gestes et leurs paramètres (`checkServiceCall`), libellés, pièces, soir                                                                                                                                                           | oui   |
| `entities.ts`       | Copie de la maison (`replaceSnapshot`, `applyStates`), liste, épingles, résumé du cockpit ; réglages des règles (scènes, boîtes, texte de la réponse)                                                                                                                                                                                    | non   |
| `shared-home.ts`    | Lot 16 : l'espace « Maison » des proches — les appareils qu'ils voient, pièce par pièce (`memberVisible`, `memberRefusal` dans `format.ts`)                                                                                                                                                                                              | non   |
| `away.ts`           | Mode absence : schéma de la proposition, phrase montrée à Alex, plan enregistré à la validation, étapes du jour (`planSteps`), annulation, voyages à proposer                                                                                                                                                                            | non   |
| `sensor-history.ts` | ADR 0059 : historique des capteurs d'ambiance choisis (`trackSensor`, `stopTracking`, `recordReadings` appelé par `replaceSnapshot`, moyennes par jour, moyenne par heure des 24 dernières heures (`hourlyReadings`), durée de garde, place occupée ; `windowStats` : relevés sur des fenêtres de temps, lu par la zone santé, ADR 0060) | non   |

## Tables (migration 0025)

| Table                  | Contenu                                                                                                                                  |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `home_entities`        | Un appareil par ligne : identifiant Home Assistant, domaine, nom, pièce, état, attributs bornés (4 Ko), épinglé                          |
| `home_settings`        | Une ligne : scènes de la soirée (début, fin) et du mode absence (départ, retour), boîtes et texte de la réponse, dernières scènes posées |
| `home_away_plans`      | Un plan par voyage validé : dates, scènes, boîtes, texte ; ce qui a déjà été fait (réponses posées, scènes posées), annulation           |
| `home_sensor_tracking` | ADR 0059 : les capteurs d'ambiance qu'Alex a choisi d'historiser (classe, unité, nom et pièce au moment du choix, arrêt)                 |
| `home_sensor_readings` | ADR 0059 : un relevé par capteur suivi et par tranche de 5 minutes, effacé à la durée de garde                                           |

## Événements

- **Émis** : `home.synced` (nombres), `home.action` (domaine, service, source : Alex, règle ou proche), `home.favorite_changed`, `home.sensor_history_changed` (suivi, arrêté, effacé ou durée changée), `home.away_planned` (nombres), `home.away_reply_set`, `home.away_scene_applied` (départ ou retour), `home.away_cancelled`. Jamais un nom d'appareil, un état ni une pièce.
- **Audit** : `home.connected`, `home.disconnected`, `home.settings_saved`, `home.sensor_history_erased`, `home.away_cancelled`.
- **Écoutés** : aucun ici ; `home.away_planned` réveille la règle « Mode absence ».

## Règles

- **Jamais** une serrure, l'alarme ni une porte motorisée (garage, portail, porte) : `controlRefusal` les refuse, et le serveur repose la question à chaque geste.
- Jamais `person`, `device_tracker` ni `camera` dans la copie : ni positions ni images.
- Un geste n'est jamais rejoué ; la copie est relue au passage suivant du worker.
- Valider un mode absence n'appelle rien : la règle exécute le plan selon les dates.
- **Proches (lot 16)** : lumières, prises, ventilateurs, chauffage, volets (pas les portes motorisées) et lecteurs ; température et humidité en lecture. Jamais une scène ni un script (une scène peut toucher une serrure), ni ce qui dit si la maison est ouverte ou vide, même en lecture. `runHomeService(…, "member")` repose la question à chaque geste ; `home.action` porte alors `source: "member"`.
