# 2026-12-21 — E — Messages : un groupe reste un groupe ; le parcours Messages est enfin lancé

Correctif de l'étape 02A de la [Communication V7](../communication/README.md) (#172), trouvé pendant l'étape 03.

- **Le défaut** : une relève qui ne décrit pas un fil (un nouveau message seul, sans la liste des conversations)
  le repassait en « conversation directe ». Un groupe pouvait donc disparaître de Réglages › Messages ›
  Conversations relevées (vue « Groupes et canaux ») au message suivant. Le nom, lui, était gardé.
- **La correction** (`src/domains/messages/threads.ts`, `ensureThread`) : seul un fil décrit peut changer de type
  ou de nom ; un fil inconnu et non décrit naît « conversation », comme avant.
- **Pourquoi personne ne l'a vu** : `tests/e2e/messages.spec.ts`, qui le vérifie de bout en bout, n'était rattaché
  à aucun projet Playwright, donc jamais lancé (ni en local ni sur GitHub). Il a maintenant son projet
  (`messages`, après `socle`).
- **Second défaut, vu par ce même parcours** : dans Conversations relevées, les cases « Relever » et « Privée »
  revenaient en arrière au clic jusqu'à la réponse du serveur (case pilotée par la seule donnée du serveur). Elles
  suivent maintenant le clic tout de suite et reviennent comme avant si l'enregistrement échoue
  (`src/components/messages/thread-inventory.tsx`).
- Test ajouté : `messages-threads.integration.ts`, « une relève qui ne décrit pas le fil garde son type et son nom »
  (échoue sans la correction).
