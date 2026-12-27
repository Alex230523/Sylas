# Atlas — le sport d'un voyage, sur place ou non (26/12/2026)

Suite de [sport et sources d'un voyage](2026-12-25-g-atlas-sport-et-sources.md). Branche `claude/atlas-sport-par-le-lieu`.

## Décision d'Alex (26/12/2026)

Le lot du 25/12 ne rapprochait une séance d'un voyage que par les dates, parce que la position d'une séance n'existe que dans sa trace chiffrée (« elle dit où Alex habite et où il dort »). Alex a dit oui à la question posée : **Voyages peut lire cette trace pour dire si la séance a eu lieu sur place.**

## Ce qui change

- **Fiche d'un voyage**, « Sport pendant le voyage » : chaque séance qui a une trace dit « sur place, près de telle étape (à N km) » ou « hors des étapes ». Le résumé compte les séances sur place.
- Une séance sans trace (salle, saisie à la main) ne dit rien de plus qu'avant ; un voyage sans étape située non plus.

## Règles

- **Sur place** : un point de la trace passe à **25 km au plus** d'une étape du voyage qui a une position. L'étape nommée est la plus proche ; la distance est arrondie au kilomètre.
- **Hors des étapes** : la trace existe, mais ne passe près d'aucune étape située.
- **On ne sait pas** (rien n'est affiché) : pas de trace, trace illisible, aucune étape située. Jamais « hors des étapes » par défaut.
- **Ce qui sort de la lecture** : un verdict, le nom d'une étape, un nombre de kilomètres. **Aucune coordonnée.** Rien n'est gardé, rien n'est écrit, rien n'est journalisé ; la trace est déchiffrée par la fonction du module Sport (`readTrack`), le temps de la comparaison.
- **Où** : la fiche d'un voyage seulement. Les statistiques, « Mon année », l'assistant et les exports restent rapprochés par les dates seules et ne lisent aucune trace.
- Module Sport éteint : aucune séance et aucune trace ne sont lues. 100 traces au plus par fiche ; au-delà : on ne sait pas.
- Une trace illisible (clé changée) ne casse pas la fiche.

## Comment

- `src/domains/travel/trip-sources.ts` : `workoutPlace` (pur), `SPORT_PLACE_KM`, et `tripSport(db, voyage, jour, { keyring, stops })`. Sans ce dernier paramètre, rien ne change : par les dates, aucune trace lue.
- `src/domains/sport/treks.ts` : seul le commentaire d'en-tête change (la trace n'est plus déchiffrée « que pour la page Trek »).
- Pas de migration, d'action, de route ni de dépendance.

## Ce que ce lot ne fait pas

- « Sur place » dans les statistiques et le bilan (il faudrait y lire toutes les traces).
- Un rayon réglable ; une distance à l'itinéraire entre deux étapes (seules les étapes comptent).
- Proposer une étape ou une visite à partir d'une trace.
