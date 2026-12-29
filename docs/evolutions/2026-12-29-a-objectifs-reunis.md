# Objectifs réunis : le module « Objectifs », première étape

- **Date** : 29 décembre 2026
- **Branche** : `claude/objectifs-centralises`, partie de `main`.
- **Demande d'Alex** : un endroit central pour tous les objectifs, dans le Hall of Fame renommé « Objectifs » : aperçu général, pilotage, perso (livres lus liés à la bibliothèque, apprendre), sport en cours et passé, carrière (un cadre par projet), finance, et le Hall of Fame à la fin.
- **Décision** : [ADR 0074](../decisions/0074-objectifs-reunis.md).

## Ce qui change

- **Menu** : « Hall of Fame » devient « Objectifs » (section Souvenirs et loisirs), ouvert sur `/objectifs`. Onglets : Aperçu, Perso, Sport, Hall of Fame.
- **Aperçu** : le résumé (en cours, en avance, dans les temps, en retard, échéance passée, atteints), « À surveiller » (ce qui prend du retard), puis les objectifs perso et sport en cours.
- **Perso** : la lecture de l'année comptée depuis la bibliothèque (livres notés « lus », avec leur date), le nombre visé si un objectif de l'année « livres lus » existe, les années passées, puis les objectifs de l'année.
- **Sport** : objectifs en cours et passés, chacun avec un lien vers sa page dans Sport.
- **Hall of Fame** : inchangé, mêmes adresses ; ses six pages ont leur rangée d'onglets à elles.

## Ce qui n'est pas fait (prochaines étapes, une pull request chacune)

1. **Apprendre** (Perso) : compétences et domaines à apprendre, avec objectif, durée, plan par étapes, liste d'envies ; temps compté depuis les séances de concentration rattachées et la saisie à la main. Nouvelles tables.
2. **Carrière** : un cadre par projet de SYLAS et un cadre « Mon emploi », deux par deux.
3. **Finance** : épargne visée, apport pour un achat (lié à un bien « à l'étude »), patrimoine net cible, budget à tenir.
4. **Pilotage** : en avance et en retard sur tout, bilan régulier, prochaine action liée aux Tâches.

## Vérifié

- `npm run check`, `npm run test:integration`, parcours `socle` + `objectifs` (voir la pull request pour les chiffres).
- Données fictives uniquement ; rien n'a été essayé sur la base d'Alex.

## À faire par Alex

- Rien à migrer. Au déploiement, le menu change de nom.
