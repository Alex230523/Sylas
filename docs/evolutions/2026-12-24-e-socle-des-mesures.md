# Santé, Sport et objets connectés — lot A : socle des mesures

- **Date** : 24 décembre 2026
- **Branche** : `claude/sante-mesures-socle`, partie de `main` à `0fc8e94`
- **Demande d'Alex** : cahier des charges « Santé, Sport, données physiologiques et objets connectés », version 1 du 23 décembre 2026. Cette fiche couvre l'audit demandé et la première partie du lot A. Les lots B et C ne sont pas commencés : ils sont listés à la fin.

## Audit (24 décembre 2026, `main` à `0fc8e94`, aucune pull request ouverte)

Le cahier des charges citait `a7a1a1d` et la PR #186 : `main` a avancé depuis (Givre lots 5 et 6, Communication V7 étapes 11A et 11B, #194 à #198 fusionnées) et plus aucune PR n'est ouverte. Rien dans ces fusions ne touche le stockage des mesures ; la page Santé › Mesures a seulement reçu le style Givre.

| Sujet                                                                                                                          | État                                                                                                          | Fichiers                                                                                      | Tests existants                                                                 |
| ------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| Réception Apple Santé (`POST /api/capture/sante`, jeton en ajout seul, 60 envois/min, 10 Mo)                                   | Déjà terminé                                                                                                  | `src/app/api/capture/sante/route.ts`, `src/domains/sport/apple-health.ts`, `health-export.ts` | `tests/unit/sport.test.ts`, `tests/integration/sport.integration.ts`, e2e lot 5 |
| Neuf mesures du jour, chiffrées, une valeur par jour, priorité Garmin (VFC, Body Battery)                                      | Déjà terminé                                                                                                  | `src/domains/health/measures.ts`, `metrics.ts` ; migrations 0018, 0054, 0060                  | `garmin.integration.ts`, `habitudes-mesures.integration.ts`                     |
| Composition corporelle, tension, SpO₂, respiration                                                                             | Absent → **livré ici** (voir plus bas)                                                                        | `catalog.ts`, `observations.ts`                                                               | nouveaux                                                                        |
| Provenance (appareil, heure), plusieurs observations par jour                                                                  | Absent → **livré ici**                                                                                        | `health_observations`                                                                         | nouveaux                                                                        |
| Répartition par membre                                                                                                         | Absent ; le stockage est prêt (`segment`), aucune source branchée n'en envoie                                 | —                                                                                             | —                                                                               |
| Fréquence cardiaque au fil de la journée (`heart_rate` : Min, Avg, Max)                                                        | Absent, à compléter                                                                                           | —                                                                                             | —                                                                               |
| Saisie à la main, import de fichier (Renpho, Withings, générique)                                                              | Absent (lot B)                                                                                                | —                                                                                             | —                                                                               |
| Priorité par sorte entre deux sources, rapprochement annulable                                                                 | À compléter : une source par sorte aujourd'hui (Apple Santé), la règle Garmin existante est conservée         | `metrics.ts`                                                                                  | `garmin.integration.ts`                                                         |
| Santé › Mesures : courbes 30/90 jours, poids sur un an, tableau des 30 jours                                                   | Déjà terminé ; périodes 7 jours, année, tout, personnalisée et comparaison à la période d'avant : à compléter | `src/app/(owner)/sante/mesures/page.tsx`, `trend-chart.tsx`                                   | e2e lot 5                                                                       |
| Six tuiles « Santé générale » d'Aujourd'hui, refermées à l'expiration                                                          | Déjà terminé ; choix des tuiles : absent                                                                      | `src/lib/health-tiles.ts`, `health-grid.tsx`                                                  | `health-tiles.test.ts`, e2e lot 14b                                             |
| Garmin (Body Battery, VFC de la nuit)                                                                                          | Déjà terminé                                                                                                  | `src/connectors/garmin.ts`                                                                    | `garmin.integration.ts`                                                         |
| Strava : cache de 7 jours, jamais lu par les analyses ni le coach                                                              | Déjà terminé, non touché                                                                                      | `src/connectors/strava.ts`, `coach-store.ts`                                                  | `sport.integration.ts`, `sport-conseils.integration.ts`                         |
| Forme du jour (sommeil, VFC, pouls), niveau et raisons sans chiffre                                                            | Déjà terminé, non touché ; la composition corporelle n'y entre pas                                            | `readiness.ts`, `readiness-store.ts`                                                          | `sport.test.ts`                                                                 |
| Réglages › Sport : jetons, couverture, derniers envois                                                                         | Déjà terminé ; checklist par appareil et centre « Santé et objets connectés » : absent (lot B)                | `src/app/(owner)/reglages/sport/page.tsx`                                                     | e2e lot 5                                                                       |
| Maison : état courant de Home Assistant (`home_entities`, relevé toutes les 5 minutes)                                         | Déjà terminé ; **aucun historique** de capteur dans SYLAS : absent (lot C)                                    | `src/connectors/home-assistant.ts`, `src/domains/home/`                                       | non relus pour cette fiche                                                      |
| Rapports et rapprochements sommeil / environnement                                                                             | Absent (lot C)                                                                                                | —                                                                                             | —                                                                               |
| Ce qui tourne réellement sur le Mac (migrations appliquées, Health Auto Export réglé, Garmin branché, capteurs Home Assistant) | **Non vérifiable d'ici**                                                                                      | —                                                                                             | —                                                                               |

Conflits : aucun (pas de PR ouverte, pas d'autre branche sur ces fichiers). Risque principal relevé : les noms de mesures de Health Auto Export pour la composition corporelle n'ont pas pu être confirmés sur un envoi réel (voir « Limites »).

## Ce qui est livré

- **Catalogue des mesures** (`src/domains/health/catalog.ts`) : 15 sortes définies (unité, nature, bornes techniques, valeur du jour). Neuf ont une source dès aujourd'hui ; six (masse musculaire, masse musculaire squelettique, indice de graisse viscérale, masse minérale osseuse, eau corporelle, métabolisme de base) sont définies pour l'import de fichier à venir et **rien n'est affiché ni créé** pour elles.
- **Observations horodatées** (`health_observations`, [ADR 0058](../decisions/0058-observations-de-sante.md)) : valeur, unité, nature et provenance chiffrées ; pas de doublon au renvoi ; correction par la source ; retrait qui efface la valeur et ne revient pas ; les sortes d'une balance au même instant partagent un numéro de prise.
- **Réception Apple Santé étendue** : poids (chaque pesée), graisse corporelle, masse maigre, IMC, taille, tour de taille, tension appariée, SpO₂, fréquence respiratoire. Unité inconnue, fraction, tension incomplète, jour sans heure : écartés et comptés, jamais devinés. Les séances et les neuf mesures du jour ne changent pas.
- **Poids du jour** : il suit les pesées gardées (dernière du jour, même reçues dans le désordre). Les jours d'avant ce socle ne sont pas touchés.
- **Santé › Mesures** : sections « Composition corporelle » (dernière valeur à son heure, écart en points pour un pourcentage, courbe sur un an, étiquette « estimation »), « Tension, oxygène et respiration » (prises appariées, provenance) et « Observations à leur heure » (60 dernières, retrait). États vides qui disent quoi brancher ; aucune silhouette tant qu'aucune valeur par membre n'existe.
- **Action** `health.observation.remove` (zone santé, connexion récente, interdite aux agents) et route `DELETE /api/medical/observations/:id`.
- **Événement** `health.observations_received` (nombre et sortes).
- **Saisie à la main** (second commit) : section « Saisir une mesure » de Santé › Mesures (poids, graisse, masse maigre, tour de taille, taille, tension à deux chiffres, SpO₂, fréquence respiratoire). Action `health.observation.add`, route `POST /api/medical/observations`. Valeur hors bornes refusée avec l'unité attendue ; heure à venir refusée ; un poids saisi devient le poids du jour.
- **Périodes** des courbes : 7 jours, 30 jours, 90 jours, 1 an. **Comparaison à la période d'avant** pour la composition corporelle : moyenne des jours mesurés et écart (en points pour un pourcentage), affichée seulement avec au moins 3 jours mesurés dans chaque période.
- **Réglages › Sport** : la liste des observations reçues, par sorte et par source, sans aucune valeur.
- **Ce qu'un envoi n'a pas gardé** (seconde pull request, branche `claude/sante-envois-non-gardes`) : pour chaque envoi d'Apple Santé, le nom de la mesure, la raison (mesure que SYLAS ne suit pas, unité inconnue pour cette mesure, date ou valeur illisible, observation retirée par Alex) et un nombre, **jamais une valeur**. Chiffré (`health:receipt:<id>:ignored`), 30 lignes au plus, gardé 60 jours avec l'envoi. Lisible dans Santé › Mesures (« Non gardé au dernier envoi ») ; Réglages › Sport dit seulement qu'il y en a et renvoie vers la zone protégée. C'est ce qui permettra de corriger un nom de mesure dès le premier envoi réel.
- **Sommeil, VFC et pouls au repos** : moyenne de la période affichée face à la période d'avant, sous les courbes, avec le nombre de jours mesurés de chaque côté (au moins 3).

## Migration

`202612241226_sante_observations.sql` : une table nouvelle, rien de modifié ni de recopié. `202612241418_sante_envois_ignores.sql` : une colonne chiffrée, vide par défaut, sur `apple_health_receipts`. À appliquer au prochain déploiement du Mac, par Alex.

## Appareils × mesures × chemin

| Appareil ou source                                                            | Chemin                                                                | Mesures                                                        | Niveau de preuve                                                                                                           |
| ----------------------------------------------------------------------------- | --------------------------------------------------------------------- | -------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| Montre Garmin (déjà utilisée)                                                 | Garmin Connect → Apple Santé → Health Auto Export                     | sommeil, pouls au repos, pas, énergie active, VO₂ max, séances | flux existant, testé sur de faux envois ; SpO₂ et respiration si Garmin Connect les écrit : non vérifié                    |
| Montre Garmin                                                                 | API personnelle Garmin                                                | Body Battery, VFC de la nuit                                   | flux existant, fausse API                                                                                                  |
| Balance qui écrit dans Apple Santé (Renpho, Withings, Garmin Index S2, Hume…) | application de la marque → Apple Santé → Health Auto Export           | poids, graisse %, masse maigre, IMC                            | lecteur écrit et testé sur de faux envois ; **noms de mesures non confirmés sur un envoi réel** ; aucun appareil testé     |
| Même balance, autres indicateurs (muscle, eau, viscéral, par membre)          | fichier exporté par l'application                                     | sortes définies au catalogue                                   | **non fait** (lot B, format à vérifier sur un vrai export)                                                                 |
| Tensiomètre qui écrit dans Apple Santé                                        | idem                                                                  | tension appariée                                               | champs `systolic` / `diastolic` confirmés dans la documentation de Health Auto Export ; faux envois ; aucun appareil testé |
| Oxymètre, montre                                                              | idem                                                                  | SpO₂, fréquence respiratoire                                   | noms non confirmés ; faux envois                                                                                           |
| Polar H10                                                                     | via la montre ou une application qui écrit la séance dans Apple Santé | séances (fréquence cardiaque moyenne et max)                   | flux des séances existant ; rien de propre à la ceinture                                                                   |
| Withings par son API, Hume, capteurs de sommeil sous matelas                  | —                                                                     | —                                                              | non fait, non vérifié                                                                                                      |
| Home Assistant (température, humidité, CO₂, PM2,5)                            | connecteur existant                                                   | état courant seulement                                         | historique : non fait (lot C)                                                                                              |

## Tests

- `npm run check` : lint, mise en forme, types, 140 fichiers et 1 130 tests unitaires verts (dont `tests/unit/sante-observations.test.ts`, 15 tests).
- `npm run test:integration` : 124 fichiers verts, 2 sautés (1 008 tests, 9 sautés), dont `tests/integration/sante-observations.integration.ts` (8 tests : saisie à la main, ancienne base lisible, pesée et composition chiffrées, renvoi identique, correction, deux pesées du même jour et envoi dans le désordre, tension appariée, retrait qui ne revient pas, valeur hors bornes, couverture sans valeur).
- `npm run db:check -- origin/main` : conforme, une migration nouvelle.
- `npm run test:e2e -- tests/e2e/lot-05.spec.ts` : 62 tests verts (les lots 0 à 5, dont Santé › Mesures étendu : zone verrouillée, composition, tension, accessibilité, retrait, saisie à la main, valeur refusée, période d'un an). **La suite de bout en bout complète n'a pas été lancée** : la CI la lancera sur la pull request.

## Limites

- Les noms `body_fat_percentage`, `body_mass_index`, `lean_body_mass`, `height`, `waist_circumference`, `blood_oxygen_saturation`, `respiratory_rate` suivent la règle de nommage de Health Auto Export mais ne sont pas dans la page de documentation lue et n'ont pas été vus dans un vrai envoi. Un nom différent serait compté « ignoré » : rien de faux ne serait écrit. À confirmer avec le premier export réel d'Alex.
- Aucun appareil n'a été testé : aucune intégration n'est « testée sur matériel ».
- La colonne « mesures » des derniers envois compte une pesée deux fois (valeur du jour et observation).
- La fréquence cardiaque au fil de la journée n'est pas gardée : non agrégée, elle ferait des milliers de lignes chiffrées par jour ; il faudra une mesure du jour (minimum, moyenne, maximum), donc une décision à part.
- Largeur 390 px et zoom 200 % : couverts par le contrôle d'accessibilité automatique, pas regardés à l'œil.

## Reste à faire

**Fin du lot A**

- Fréquence cardiaque (`heart_rate`), observations de sommeil par source, heure exacte du coucher déjà gardée par nuit.
- Santé › Mesures en sections avec navigation, périodes « tout » et personnalisée, comparaison à la période d'avant pour les pas et l'énergie active, tendance lissée avec sa méthode, choix des tuiles d'Aujourd'hui.

**Lot B** : centre « Santé et objets connectés », fiches d'appareil, import de fichier avec aperçu (Renpho d'abord, sur un vrai export), fiches de compatibilité, priorité par sorte entre sources, Withings par API : écarté pour l'instant.

**Lot C** : historique des capteurs choisis de Home Assistant, vues par pièce, rapports locaux, rapprochement sommeil / chambre (coupé par défaut, zone santé seulement), rappels neutres.

## Décisions d'Alex (24 décembre 2026)

- ADR 0058 : **acceptée**.
- Withings par son API : **non pour l'instant** (une balance Withings passerait par Apple Santé).

## Attendu d'Alex

1. Un premier **export réel** de Health Auto Export avec les mesures de balance (dès qu'une balance écrit dans Apple Santé), pour confirmer les noms.
2. Un **fichier d'export Renpho** réel, avant d'écrire l'import (lot B).
