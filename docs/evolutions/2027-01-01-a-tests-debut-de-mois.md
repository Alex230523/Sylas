# Tests : ils ne cassent plus le 1er du mois ni juste après minuit

- **Date** : 1er janvier 2027
- **Branche** : `claude/tests-debut-de-mois`, partie de `main` à `31ad316d`
- **Demande d'Alex** : « Corrige les PR existantes dans GitHub. » Les PR #371 et #372 étaient rouges sur les mêmes huit essais, tous déjà sur `main` : aucun ne venait de ces PR.

## Ce qui cassait

La CI de ces deux PR a tourné le 1er janvier entre 00 h 02 et 00 h 30 (Bruxelles). Huit essais dépendaient du jour ou de l'heure :

| Essai                                     | Cause                                                                                                      | Quand                                           |
| ----------------------------------------- | ---------------------------------------------------------------------------------------------------------- | ----------------------------------------------- |
| `objectifs.spec.ts` (pilotage)            | objectif du 1er janvier au 31 décembre : pas encore « en retard » en tout début d'année                    | début janvier                                   |
| `v7-messages-rattraper.spec.ts`           | « Ce mois » ne contient pas des messages d'il y a une heure                                                | le 1er du mois, la première heure               |
| `v7-recherche.spec.ts`                    | « de ce mois-ci » ne contient pas la facture d'hier ; « le mois dernier » compté en UTC                    | le 1er du mois, toute la journée                |
| `lot-05.spec.ts` (plan de la semaine)     | le lundi suivant portait déjà une séance laissée par un parcours d'avant                                   | certains jours de la semaine (dont le vendredi) |
| `v7-messages-enregistres.spec.ts`         | un séparateur de jour en plus décale le défilement : un bouton à moitié sous la barre fixe, compté par axe | juste après minuit                              |
| `conseil-apres-seance.integration.ts` (2) | séances « aujourd'hui 00 h 05, 40 min » : elles finissent dans le futur                                    | avant 00 h 50                                   |
| `fiches-22.integration.ts`                | nom du mois attendu en UTC, affiché à l'heure de Bruxelles                                                 | de 23 h à minuit UTC le dernier jour du mois    |

## Ce qui change

Seulement des essais ; aucun code de SYLAS. Chaque essai choisit une donnée qui ne dépend plus du calendrier : année glissante, « d'hier à aujourd'hui », « les 7 derniers jours », premier lundi libre, retour en haut de page avant axe, séances de la veille, mois de Bruxelles.

## Vérifié

- Le plan de la semaine cassait encore le 1er janvier à 2 h : reproduit sur `main`, puis passé après correction (chaîne `lot-5`, 73 essais).
- Le bouton sous la barre fixe : reproduit en décalant l'heure des messages de l'essai pour qu'ils enjambent minuit, puis passé après correction ; passé aussi sans décalage.
- Les autres : lus dans le journal de la CI et dans le code ; ils passent maintenant, mais leur cas de panne (1er du mois, première heure) n'a pas été rejoué.
- `npm run check` : OK. Les deux fichiers d'intégration : 13 passés.

## Limite

- D'autres essais peuvent dépendre du calendrier sans avoir cassé cette nuit : seuls ceux qui ont échoué ont été corrigés.
