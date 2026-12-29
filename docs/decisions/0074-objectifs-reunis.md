# 0074 — Objectifs réunis : un module « Objectifs », le Hall of Fame en dernier onglet

- **Date** : 2026-12-29
- **Statut** : Acceptée (demande d'Alex du 29 décembre 2026 : « intègre un truc centralisé dans hall of fame que tu renommes en objectifs », avec un aperçu général, un pilotage, perso, sport, carrière, finance, et le Hall of Fame à la fin)
- **Lot** : hors lot, suite du lot 6 ([ADR 0031](0031-hall-of-fame.md)) et de l'étape 43 du plan unique

## Contexte

Les objectifs existaient à quatre endroits sans page commune : Sport (volumes et courses), Hall of Fame (objectifs de l'année), Journal (cibles d'habitudes), Finances (budgets du mois). Rien pour apprendre, pour la carrière ou pour l'épargne, et aucun endroit où voir d'un coup ce qui prend du retard.

## Décision

- **Le module du menu s'appelle « Objectifs »** et s'ouvre sur `/objectifs`. Ses onglets : Aperçu, Perso, Sport, puis **Hall of Fame en dernier**. Les onglets Pilotage, Carrière et Finance arrivent avec leurs propres pull requests ; aucun onglet vide n'est affiché en attendant.
- **Le module garde son identifiant `hall-of-fame`** (réglage d'activation, éléments, automatisations, événements) : seul le libellé change. Rien à migrer.
- **Le Hall of Fame garde toutes ses adresses** (`/hall-of-fame`, `/billets`, `/objectifs`, `/bucket-list`, `/frise`, `/recap`) et reçoit une rangée d'onglets à lui, sous ceux d'Objectifs. Les liens existants (trophées d'Aujourd'hui, frise, récap) ne changent pas.
- **Rien n'est recopié.** Un objectif reste dans sa table et se crée, se modifie et s'atteint dans sa page d'origine (Sport, objectifs de l'année). Objectifs **lit** : `src/domains/objectives` ramène chaque objectif à une même carte (titre, origine, détail, part atteinte, rythme) avec un lien vers sa page.
- **Un seul calcul du rythme** : la part atteinte comparée à la part de la période écoulée, « en avance » ou « en retard » au-delà de 5 points d'écart, comme le faisaient déjà les objectifs de l'année. Une course ne se mesure pas avant le jour J : elle n'a pas de rythme, puis « échéance passée » tant que son résultat n'est pas noté. Un objectif atteint ou abandonné n'a plus de rythme.
- **La lecture se compte depuis la bibliothèque** : un livre noté « lu » compte l'année de sa date de fin de lecture (la date du jour quand Alex le marque « lu » sans en donner). Un livre lu sans date ne compte dans aucune année, et la page le dit. L'objectif de lecture de l'année est l'objectif de l'année existant, mesure « livres lus ».
- **Aucune écriture nouvelle, aucune table, aucune migration** dans cette première étape : trois lectures par page.

## Conséquences

- Les objectifs de sport apparaissent dans Objectifs même si l'on arrive par le module Hall of Fame ; ils se gèrent toujours dans Sport.
- Les cibles d'habitudes (Journal) et les budgets du mois (Finances) ne sont pas encore dans l'aperçu : ils viendront avec Pilotage et Finance.
- Les objectifs de santé (poids visé) restent dans la zone Santé et n'entrent pas dans l'aperçu : leurs chiffres ne sortent pas de cette zone.

## Alternatives écartées

- **Une table unique `objectives` où tout recopier** : deux sources pour un même objectif, et une migration de données pour un gain d'affichage.
- **Renommer l'identifiant et les adresses du module** : une quarantaine de fichiers, des liens enregistrés (éléments, événements) à réécrire, pour un changement de libellé.
- **Afficher dès maintenant les onglets Pilotage, Carrière et Finance, vides** : une page qui ne fait rien ressemble à une page cassée.
