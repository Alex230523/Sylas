# 29 décembre 2026 (f) — Importer des courses : le fichier d'une sortie, et ce que Strava montre sans que ce soit gardé

Demande d'Alex : « Pour Strava, je veux que l'app essaye de garder les infos par tous les moyens. J'aimerais aussi un bouton importer les dernières courses. » Maquette validée : « À valider · Courses gardées et relances » (points 1 et 2 ; les relances viennent dans une autre pull request).

## Pourquoi pas « tout prendre chez Strava »

L'accord de l'API Strava interdit de garder ce que l'API donne plus de 7 jours, où que ce soit — une copie sur le Mac d'Alex compte aussi (ADR 0028). Les fichiers qu'Alex exporte lui-même et son archive sont ses propres données : SYLAS les garde sans limite.

## Ce qui change

- **Sport › Course : bouton « Importer des courses »**, qui ouvre `/sport/importer`.
- **Fichier d'une sortie** : un ou plusieurs fichiers `.gpx`, `.tcx`, `.fit` (compressés `.gz` ou non, 12 Mo au plus). La sortie est créée avec sa distance, sa durée, son dénivelé et sa trace chiffrée ; records, médailles et objectifs se mettent à jour comme pour une séance arrivée seule. Une séance du même sport qui commence à 15 minutes près n'est pas doublée : elle garde ses chiffres et reçoit ce qui lui manquait. Rejouer un fichier ne crée rien. Un fichier refusé dit pourquoi (format, illisible, sans trace, sans heure, date impossible).
- **« Vues chez Strava, pas encore gardées »** : les courses du cache Strava (7 jours) sans séance dans SYLAS, avec le nombre de jours restants et un lien vers la page Strava où exporter le GPX. C'est une comparaison faite à l'affichage : rien n'est copié du cache.
- **Apple Santé** : le dernier envoi reçu, et le geste à faire sur l'iPhone pour rattraper une période (SYLAS reçoit, il ne peut pas aller chercher).
- **Archive Strava complète** : la page renvoie au pas-à-pas existant ; `--sports running` importe les courses (vérifié : « Run » et « Trail Run » sont reconnus).

## Technique

- `src/domains/sport/activity-files.ts` (`importActivityFile`), `src/domains/sport/strava-kept.ts` (`unkeptActivities`, pur).
- Action `sport.activity.import_file` — **interdite aux agents** (un fichier choisi par Alex sur son appareil). Route `POST /api/sport/importer`.
- Nouvelle source de séance `file` (« Fichier importé »). Migration `202612292138_sport_import_fichier` : les deux contraintes de source.
- Événement `sport.activity_file_imported` : le résultat et le sport, jamais le nom du fichier ni un lieu.
- Aucune dépendance nouvelle.

## Limites connues

- L'archive complète ne se dépose pas encore dans la page (un `.zip` de plusieurs centaines de Mo ne passe pas par un envoi du navigateur, et SYLAS n'a pas de lecteur de `.zip`) : elle reste une commande sur le Mac.
- Pas encore de notification la veille de la disparition d'une course vue chez Strava.
- Un fichier sans fréquence cardiaque ni calories n'en invente pas : seuls la trace, la distance, la durée et le dénivelé sont lus.
- Le sport se choisit pour tout le lot de fichiers (course à pied par défaut).

## Vérifié

- Unitaires : `tests/unit/strava-kept.test.ts`.
- Intégration : `tests/integration/sport-import-fichier.integration.ts`.
- Bout en bout : `tests/e2e/lot-05.spec.ts`, « importer des courses… ».
