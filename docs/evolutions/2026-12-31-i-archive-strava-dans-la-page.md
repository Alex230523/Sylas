# Sport : l'archive Strava se dépose dans la page

- **Date** : 31 décembre 2026
- **Branche** : `claude/strava-archive-zip`, partie de `main` à `ca1d9ef8`
- **Demande d'Alex** : « Pour Strava, je veux que l'app essaye de garder les infos par tous les moyens » (29/12) ; point resté ouvert de la note du 29/12 (f), confirmé le 31/12.

## Ce qui change

- Sport › Course › « Importer des courses » › « Archive Strava complète » : un champ pour le `.zip` que Strava envoie par mail, et les sports à importer (course à pied et randonnée cochées d'avance).
- Un aperçu dit combien d'activités seront importées, combien ont une trace, combien sont d'un autre sport. Le bouton « Importer N activités » lance l'import, avec l'avancement, puis le bilan : créées, rapprochées d'une séance déjà là, mises à jour, traces gardées, traces illisibles.
- Rejouable : relancer, même après une coupure, ne double rien (mêmes règles que la commande).

## Comment c'est fait

- Le `.zip` pèse souvent plusieurs centaines de Mo : il **n'est pas envoyé**. Le navigateur l'ouvre (`src/components/sport/zip-file.ts` : table des fichiers lue à la fin, fichiers lus par tranches, décompression du navigateur, ZIP64 compris ; aucune dépendance), lit `activities.csv` avec la même fonction pure que la commande, et envoie les activités par lots de 20 (6 Mo de traces au plus), chacune avec le fichier de sa trace.
- Côté SYLAS : `src/domains/sport/strava-archive-import.ts` (`importArchiveBatch`) valide le lot, tire le sport du type Strava (jamais reçu du navigateur), relit les traces et appelle `importStravaArchive`, comme la commande. Action `sport.strava_archive.import`, fermée aux agents. Route `POST /api/sport/importer/archive` (16 Mo au plus).
- Une trace de plus de 12 Mo ou illisible n'empêche pas l'activité d'entrer : elle est comptée.
- Pas de migration, pas de nouvelle dépendance. L'événement existant `sport.strava_archive_imported` part une fois par lot.
- C'est l'archive de ses propres données, pas l'API Strava : la règle des 7 jours ne s'y applique pas (ADR 0028).

## Tests

- Unitaires : `tests/unit/zip-file.test.ts` (3). Intégration : `tests/integration/sport-archive-strava-lots.integration.ts` (3).
- Bout en bout : `tests/e2e/sport-archive-strava.spec.ts` (2), avec une archive fictive fabriquée par `tests/support/zip.ts`.

## Limites connues

- Pas essayé avec une vraie archive de Strava (les essais utilisent une archive fabriquée, sans ZIP64).
- Le navigateur doit savoir décompresser (`DecompressionStream`) : Safari 16.4 ou plus récent, Chrome, Firefox récents.
- L'onglet doit rester ouvert pendant l'import ; une coupure se rattrape en relançant.
- Les photos et le reste de l'archive ne sont pas lus.
