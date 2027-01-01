# Veille légale : un contrôle chaque janvier

- **Date** : 1er janvier 2027
- **Branches** : `claude/veille-legale` (registre et décision, #386, fusionnée), puis `claude/veille-legale-filet`, partie de `main` à `e2480208` (la trace et le filet dans SYLAS)
- **Demande d'Alex** : « pour tous les points qui sont légaux je veux un check tout le temps en janvier et me fais une notif : soit propose modif, soit me dis que c'est ok rien ne change ».

## Ce qui est fait

- Le registre des repères légaux de SYLAS : `docs/VEILLE-LEGALE.md` (huit lignes : défraiements, repères fiscaux de Prêt, bail, garantie légale, Strava).
- La décision : ADR 0084. La règle pour les agents : une ligne dans `AGENTS.md`.
- Hors du dépôt : une tâche planifiée de Claude, les 5 et 25 janvier, et le premier relevé (1er janvier 2027), noté dans le registre.

## Le filet dans SYLAS (demande suivante d'Alex : « est-ce que le contrôle est intégré à Sylas ? je pourrais débrancher claude et mettre chat à la place par exemple ? »)

- La consigne du contrôle est écrite dans le registre : elle ne dépend d'aucun agent.
- Action `tasks.legal_review.record` (un agent la fait seul) : note un passage (année, modifications proposées, pas encore publiés, non vérifiés), table `legal_reviews` (migration `202701011238_veille_legale_releves`), événement `task.legal_review_recorded` sans montant, et notification à Alex même quand rien ne change.
- Règle d'Automatisations « Veille légale : contrôle de janvier manquant », chaque jour à 9 h, allumée : sans passage noté pour l'année, un rappel à partir du 27 janvier, un second à partir du 10 février.
- Pas d'écran : le résultat arrive par les notifications et la tâche de compte rendu. Alex ne peut pas noter lui-même un contrôle fait à la main (pas de bouton) : les deux rappels partiraient quand même.

## Tests

- Unitaires (`legal-review.test.ts`) : titres, étapes du rappel, bornes de l'entrée, matrice d'autonomie, règle au catalogue.
- Intégration (`veille-legale.integration.ts`) : passage noté par l'action (ligne, événement, notification), rappel une fois par étape, année déjà contrôlée, essai à blanc.

## Ce qui reste

- Les valeurs 2027 pas encore publiées le 1er janvier (plafond majoré du sport, repères fiscaux des revenus 2027) : au passage du 25 janvier.
- Les repères fiscaux 2027 de `tax-notes.ts` demanderont une pull request quand ils seront publiés.
