# 0020 — Centre d'automatisations : règles en code, état en base, journal visible

- **Date** : 2026-12-02
- **Statut** : Acceptée
- **Lot** : 02

## Contexte

Le plan directeur décrit 38 automatisations (« mail → tâche », « briefing du matin », « colis et retours »…) qui doivent devenir des règles « quand… alors… » visibles : un interrupteur, un journal d'exécution, un bouton « Tester ». Alex doit pouvoir en ajouter de simples sans toucher au code, et aucune ne doit envoyer un mail ou écrire dans une application sans sa validation. Le socle fournit déjà la lecture du journal d'événements dans l'ordre et sans trou ([ADR 0005](0005-journal-d-evenements.md)).

## Décision

**Un moteur unique (`src/automations/engine.ts`) exécute deux sortes de règles : celles de SYLAS, écrites en code (`src/automations/catalog.ts` et `builtin.ts`), et celles d'Alex, décrites en données (`automation_rules.definition`). La base garde l'état (interrupteur, horaire choisi, dernier passage) et le journal (`automation_runs`).**

- **Déclencheurs** : un événement du journal (le moteur est un consommateur à curseur, réveillé par LISTEN), un horaire (toutes les N minutes, chaque jour à HH:MM, chaque semaine, en heure de Bruxelles ; `next_run_at`), ou « Lancer maintenant » (`run_requested_at`). Une règle programmée peut aussi être réveillée par un événement (« Tri des captures » à chaque capture).
- **Une fois par événement** : un passage par (règle, événement), garanti par un index unique ; chaque règle s'exécute dans son propre SAVEPOINT : l'échec de l'une n'annule ni les autres ni l'avancée du curseur, il est noté dans son journal et Alex est prévenu (une fois par jour et par règle).
- **Démarrage** : le worker installe le catalogue (`syncBuiltinRules`) et place le curseur au bout du journal : une mise à jour ne rejoue pas l'historique.
- **Module coupé** : une règle dont un module est coupé (Réglages › Modules) ne tourne pas, et la page le dit.
- **Tester** : la règle s'exécute à blanc dans une transaction **toujours annulée**, sur le dernier événement concerné ou maintenant ; le résultat (« créerait 1 tâche… ») s'affiche, rien n'est gardé ni envoyé.
- **Règles d'Alex** : déclencheur parmi les événements sûrs (mail trié, tâche faite, colis, demande d'utilisateur, conflit d'agenda, synchronisation en échec), conditions simples (type, urgence, contexte, état, application) et **deux actions seulement** : notifier, ou créer une tâche (titre avec `{titre}`). Pas d'envoi, pas d'appel extérieur.
- **Actions sortantes** : une règle de SYLAS qui agit hors de SYLAS le dit sur sa carte (« Ranger les newsletters » archive chez le fournisseur, coupée par défaut) ; les autres passent par une **proposition** à valider ([ADR 0019](0019-assistant.md)).
- **Journal** : chaque passage note son état (fait, rien à faire, échec), un résumé **sans contenu** (« 1 tâche créée depuis le mail ») et les éléments touchés ; il est gardé 180 jours. Les détails (titres) ne s'affichent que pour un essai à blanc.

## Conséquences

- Les automatisations du lot 1 (modèles de préparation, échéances récurrentes) deviennent des règles du centre, avec interrupteur et journal ; le worker n'a plus de tâche dédiée pour elles.
- Ajouter une automatisation de SYLAS = une entrée du catalogue + un gestionnaire + ses tests ; le catalogue est la liste à jour, affichée dans `/automatisations`.
- Le moteur lit le journal derrière la plus vieille transaction ouverte : une synchronisation longue retarde les règles d'autant (5 minutes au plus).

## Alternatives écartées

- **n8n ou un autre outil d'automatisation à côté** : un service de plus sur le NAS, des identifiants à lui confier, et des règles hors du journal et des tests de SYLAS. Reste possible plus tard pour un branchement ponctuel.
- **Toutes les règles en données (moteur générique)** : les règles de SYLAS ont besoin de vraie logique (planifier une semaine, rapprocher une réponse d'une demande) ; les écrire en code les rend testables.
- **Déclencheurs SQL (triggers) dans la base** : invisibles, difficiles à tester et à couper, sans journal lisible.
- **Laisser les règles d'Alex envoyer des mails ou appeler des adresses** : une erreur de condition enverrait en masse ; les deux actions sûres couvrent les besoins décrits.
