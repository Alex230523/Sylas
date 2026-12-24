# `actions/` — la couche d'actions (lot 15, ADR 0045)

Toute écriture d'un module migré passe par une **action** : un nom (`tasks.create`), un schéma Zod, une règle d'autorisation commune, et une seule transaction où vivent ses écritures, ses événements et son audit. Les routes, les Raccourcis, et demain l'assistant, les agents et le worker l'appellent ; aucun ne touche les tables autrement.

## Fichiers

<<<<<<< HEAD
| Fichier           | Rôle                                                                                                                               |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `action.ts`       | `Principal` (qui agit), `defineAction`, `authorize` (la règle commune), `actorOf` (l'acteur du journal)                            |
| `run.ts`          | `runAction(db, principal, nom, entrée, meta)` : valide, autorise (un refus va au journal d'audit), exécute dans une transaction    |
| `registry.ts`     | Le catalogue : seules ces actions existent pour les portes                                                                         |
| `gateway.ts`      | Lot 17 : la passerelle des agents (lire, agir, proposer ; arrêt général, débit, journal) et leur catalogue en schéma JSON          |
| `mcp.ts`          | Lot 17, partie 2 : le protocole MCP (initialisation, outils, appels), traduit vers la passerelle des agents                        |
| `agents.ts`       | Lot 17 : créer, modifier, révoquer un agent, ses règles, l'arrêt général (interdit aux IA, connexion récente)                      |
| `tasks.ts`        | Tâches : `tasks.create`, `tasks.capture`, `tasks.update`, `tasks.archive`, `tasks.plan`, `tasks.unplan` ; `sport.maintenance_done` |
| `business.ts`     | Fenêtres de projet : plafonds, journées défrayées, sponsors et subsides, versements                                                |
| `agenda.ts`       | Agenda : événements, dates d'une série, conflits, relance d'un envoi, réglages d'un calendrier ; échéances récurrentes             |
| `finances.ts`     | Finances : classement, propositions de Claude, avances, budgets suivis, consentement bancaire, réglages ; budget de SYLAS          |
| `mail.ts`         | Mails : traité, rangement, brouillon, envoi, tri (correction, relance), état d'un colis                                            |
| `crm.ts`          | CRM : personnes, organisations, échanges notés, relations, carnets, relance vers iCloud                                            |
| `home.ts`         | Page Maison : favoris, réglages, taille de « Chez moi », relire la maison ; Streameo : lectures, liste « À voir »                  |
| `notes.ts`        | Notes : écrire, modifier, retirer, note de réunion, compte rendu d'un mémo                                                         |
| `travel.ts`       | Voyages : voyages, étapes, lieux, checklist, couverture, photos, dépenses, carnet                                                  |
| `journal.ts`      | Journal : entrée du jour (chiffrée), photographie de la journée, habitudes                                                         |
| `hall-of-fame.ts` | Hall of Fame : billets, bucket list, objectifs de l'année, trophées, récap de l'année                                              |
| `sport.ts`        | Sport : rotation, compétences, matériel, entretiens, objectifs, réglages, séances                                                  |
| `inventory.ts`    | Inventaire : objets, livres, catégories, envies, prêts, photos et couvertures, étagères, rangement                                 |
| `homestead.ts`    | Homestead : espaces, éléments, dépenses, plantes, terrains et critères, trouvailles, plan 3D, réseaux, chauffage, entretiens       |
| `organization.ts` | Organisation : projets, catégories et modèles de tâches, contextes, liens entre éléments, modules                                  |
| `hub.ts`          | Méga hub : état d'une demande, fermeture d'une tâche dans son application                                                          |
| `cockpit.ts`      | Aujourd'hui : écarter une remarque de SYLAS pour la journée (`cockpit.remark.dismiss`, interdit aux agents)                        |
| `health.ts`       | Santé : fiche, problèmes, vaccins, soignants, rendez-vous, prises de sang, génome, traitements, prises                             |
=======
| Fichier           | Rôle                                                                                                                                                                                                                                    |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `action.ts`       | `Principal` (qui agit), `defineAction`, `authorize` (la règle commune), `actorOf` (l'acteur du journal)                                                                                                                                 |
| `run.ts`          | `runAction(db, principal, nom, entrée, meta)` : valide, autorise (un refus va au journal d'audit), exécute dans une transaction                                                                                                         |
| `registry.ts`     | Le catalogue : seules ces actions existent pour les portes                                                                                                                                                                              |
| `gateway.ts`      | Lot 17 : la passerelle des agents (lire, agir, proposer ; arrêt général, débit, journal) et leur catalogue en schéma JSON                                                                                                               |
| `mcp.ts`          | Lot 17, partie 2 : le protocole MCP (initialisation, outils, appels), traduit vers la passerelle des agents                                                                                                                             |
| `agents.ts`       | Lot 17 : créer, modifier, révoquer un agent, ses règles, l'arrêt général (interdit aux IA, connexion récente)                                                                                                                           |
| `tasks.ts`        | Tâches : `tasks.create`, `tasks.capture`, `tasks.update`, `tasks.archive`, `tasks.plan`, `tasks.unplan` ; `sport.maintenance_done`                                                                                                      |
| `business.ts`     | Fenêtres de projet : plafonds, journées défrayées, sponsors et subsides, versements                                                                                                                                                     |
| `agenda.ts`       | Agenda : événements, dates d'une série, conflits, relance d'un envoi, réglages d'un calendrier ; échéances récurrentes                                                                                                                  |
| `finances.ts`     | Finances : classement, propositions de Claude, avances, budgets suivis, consentement bancaire, réglages ; budget de SYLAS                                                                                                               |
| `mail.ts`         | Mails : traité, rangement, brouillon, envoi, tri (correction, relance), état d'un colis                                                                                                                                                 |
| `crm.ts`          | CRM : personnes, organisations, échanges notés, relations, carnets, relance vers iCloud                                                                                                                                                 |
| `home.ts`         | Page Maison : favoris, réglages, taille de « Chez moi », relire la maison                                                                                                                                                               |
| `notes.ts`        | Notes : écrire, modifier, retirer, note de réunion, compte rendu d'un mémo                                                                                                                                                              |
| `travel.ts`       | Voyages : voyages, étapes, lieux, checklist, couverture, photos, dépenses, carnet ; import Pin Traveler et annulation d'un lot, dépôts du dossier surveillé (le jeton « Voyages » ne fait que déposer), accompagnants, bilan de l'année |
| `journal.ts`      | Journal : entrée du jour (chiffrée), photographie de la journée, habitudes                                                                                                                                                              |
| `hall-of-fame.ts` | Hall of Fame : billets, bucket list, objectifs de l'année, trophées, récap de l'année                                                                                                                                                   |
| `sport.ts`        | Sport : rotation, compétences, matériel, entretiens, objectifs, réglages, séances                                                                                                                                                       |
| `inventory.ts`    | Inventaire : objets, livres, catégories, envies, prêts, photos et couvertures, étagères, rangement                                                                                                                                      |
| `homestead.ts`    | Homestead : espaces, éléments, dépenses, plantes, terrains et critères, trouvailles, plan 3D, réseaux, chauffage, entretiens                                                                                                            |
| `organization.ts` | Organisation : projets, catégories et modèles de tâches, contextes, liens entre éléments, modules                                                                                                                                       |
| `hub.ts`          | Méga hub : état d'une demande, fermeture d'une tâche dans son application                                                                                                                                                               |
| `cockpit.ts`      | Aujourd'hui : écarter une remarque de SYLAS pour la journée (`cockpit.remark.dismiss`, interdit aux agents)                                                                                                                             |
| `health.ts`       | Santé : fiche, problèmes, vaccins, soignants, rendez-vous, prises de sang, génome, traitements, prises                                                                                                                                  |
>>>>>>> origin/main

Côté Next.js, `ownerAction(request, nom, (corps) => entrée, { maxBytes })` (`src/server/actions.ts`) fait origine, session, corps JSON borné et action d'un coup ; `ownerUploadAction` fait de même pour un fichier (le génome). Une action marquée `recentAuth` (la santé) exige une connexion récente : la porte le vérifie avant de lire la demande. Une action qui chiffre lit le trousseau par `keyringOf(ctx)` : la porte le prête (`services.keyring`), un appel sans trousseau échoue avant d'écrire quoi que ce soit.

L'assistant de SYLAS agit aussi par ici (lot 17, partie 3) : `assistant.ts` lui donne `actions_disponibles`, `decrire_action` et `agir`, en tant qu'agent `assistant`, selon la matrice.

## Qui peut quoi

| Qui (`Principal`)                  | Règle                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `owner` (Alex, sa session)         | Tout                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `system` (worker, automatisation…) | Tout : c'est du code de SYLAS, jamais une requête venue de dehors                                                                                                                                                                                                                                                                                                                                                                                             |
| `token` (Raccourci iOS)            | Seulement les actions de sa portée (`tokenScopes`) : « capture » n'ajoute qu'une tâche « à trier », « homestead » qu'une trouvaille « à trier »                                                                                                                                                                                                                                                                                                               |
| `member` (proche invité)           | Seulement les actions qui déclarent un espace partagé (`space`) qu'Alex lui a ouvert, au niveau demandé (l'écriture comprend la lecture). Ses espaces sont relus en base à chaque action ([ADR 0046](../../docs/decisions/0046-membres-et-espaces-partages.md)). Son acteur au journal : `member:<id>`                                                                                                                                                        |
| `agent` (IA qui agit)              | Selon `agents` ([ADR 0050](../../docs/decisions/0050-matrice-d-autonomie.md)) et ce qu'Alex accorde à l'agent, relu en base par `runAction` (`loadAgentGrant`) : actif (ni arrêt général, ni révoqué, ni expiré), module ouvert, écart éventuel. `autonomous` s'exécute ; `validation` ne s'exécute que par une proposition validée (`approved`) ; `forbidden` jamais, quel que soit l'écart. L'assistant de SYLAS est l'agent `assistant` (tous les modules) |

L'autorisation est décidée **avant** la validation de l'entrée : qui n'a pas le droit n'apprend rien du schéma. Un refus répond `FORBIDDEN` et s'inscrit au journal d'audit (`action.denied` : quelle action, quel genre de demandeur, pourquoi), en dehors de toute transaction pour rester même si l'appelant annule.

## Espaces partagés (lot 16)

Une action qu'un proche peut appeler déclare son espace : `space: { id: "livres", level: "write" }`. Sa route passe par `memberAction(request, nom)` (`src/server/actions.ts`), qui vérifie l'origine, la session du proche (sécurité complète) et l'espace, puis lance l'action ; `runAction` relit les espaces en base avant de décider. Une action partagée est interdite aux agents (`agents: "forbidden"`) : une IA n'agit pas au nom d'un proche. Aujourd'hui : `library.borrow.request`, `library.borrow.cancel`, `streameo.watch.forget_mine`, `travel.shared_checklist.add` et `travel.shared_checklist.toggle` (`spaces.ts`). Ce que voient les proches (partager un calendrier, relier un profil Streameo, partager un voyage) se décide par Alex seul : `calendar.calendar.share`, `streameo.profile.assign` et `travel.trip.share`, interdites à toute IA, connexion récente.

## Hors ligne (lot 19)

`offline.ts` applique, au retour du réseau, ce qu'Alex a fait sans réseau (route `POST /api/hors-ligne/operations`). Chaque opération passe par `runAction` avec les droits d'Alex, dans sa propre transaction, et s'inscrit dans `offline_operations` sous l'identifiant choisi par le navigateur : la renvoyer rend la même réponse sans rien refaire. Une modification porte la version de l'élément vu par Alex (`items.updated_at`, en microsecondes) ; si l'élément a changé depuis, rien n'est écrit et le conflit revient au navigateur. Une panne (base injoignable) n'est pas un refus : l'envoi échoue et l'opération reste en attente.

## Ajouter une action

1. La fonction d'écriture reste dans son module (`src/domains/…`), avec son `emitEvent` et son `audit`.
2. La déclarer ici avec `defineAction` : nom `module.verbe`, module du catalogue, phrase en français, effet, politique pour les agents selon l'ADR 0050, schéma d'entrée.
3. L'ajouter au catalogue (`registry.ts`), clé = nom.
4. Faire passer la route par `ownerAction`, et ajouter la fonction d'écriture à la liste `writesGoThroughActions` d'`eslint.config.mjs`.
5. `tests/unit/actions.test.ts` vérifie le catalogue ; un test d'intégration du module vérifie l'écriture.

## Politique des agents par module (ADR 0050)

| Module       | Seule                                                                           | Sur validation                                                                           | Interdit                                                                                                 |
| ------------ | ------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| Tâches       | créer, modifier, archiver, échéances                                            | placer dans l'agenda, retirer une échéance                                               | —                                                                                                        |
| Agenda       | relancer un envoi en échec                                                      | créer, modifier, supprimer un événement ; conflit ; calendrier                           | partager un calendrier avec les proches                                                                  |
| Finances     | classer une transaction (annulable par Alex)                                    | avance, entité d'un budget, consentement, coût fixe                                      | trancher ses propres propositions, annuler un classement, ses limites, plafond du budget                 |
| Santé        | —                                                                               | —                                                                                        | tout                                                                                                     |
| Mails        | traité, ranger, préparer un brouillon, relancer le tri, colis                   | envoyer, jeter un brouillon                                                              | corriger le tri (c'est la vérité d'Alex)                                                                 |
| CRM          | organisation, noter un échange, relier deux personnes, relance vers iCloud      | personne (iCloud), retirer un échange ou une relation, carnet                            | —                                                                                                        |
| Maison       | épingler un appareil, relire la maison                                          | réglages, taille de « Chez moi »                                                         | —                                                                                                        |
| Notes        | écrire, modifier, note de réunion, relancer un compte rendu                     | retirer                                                                                  | —                                                                                                        |
| Voyages      | créer, modifier, étapes, lieux, checklist, couverture, relier une dépense       | retirer, détacher une dépense, écrire le carnet                                          | —                                                                                                        |
| Journal      | photographier la journée                                                        | organiser les habitudes                                                                  | écrire l'entrée du jour, cocher une habitude                                                             |
| Hall of Fame | billet, idée de bucket list, recalculer le récap                                | cocher la bucket list, objectifs, trophées, texte du cadre, tout retrait                 | —                                                                                                        |
| Sport        | rotation, compétences, matériel, entretiens                                     | objectifs, réglages, étape d'une compétence, corriger une séance, tout retrait           | ajouter, confirmer ou écarter une séance (ce qu'Alex a fait)                                             |
| Inventaire   | objets, livres, catégories, envies, photos, étagères, ranger un élément         | prêt, envie obtenue, rangement complet, tout retrait                                     | —                                                                                                        |
| Homestead    | espaces, éléments, plantes, annonces, trouvailles, plan 3D, réseaux, entretiens | critères, terrain et relief, étagères d'un meuble, entretien fait, tout retrait          | valider une trouvaille proposée                                                                          |
| Organisation | projet, lier deux éléments, citation, trier une demande du hub                  | catégories, modèles de tâches, contextes, modules, fermer une tâche du hub, tout retrait | —                                                                                                        |
| Proches      | —                                                                               | —                                                                                        | tout : inviter, ouvrir un espace, annuler une invitation, retirer un accès (connexion récente pour Alex) |

## Pas encore migré

- **Les connexions** de comptes et de connecteurs (Apple Calendar, Actual, Home Assistant, boîtes mail, Strava, Immich, GitHub) et les jetons de Raccourcis : ce sont des secrets, ils suivront avec les connecteurs (lot 20).
- **Les appels à un service extérieur avant d'écrire** : brouillon ou message proposé par l'IA, livre par ISBN, scan d'une étagère, geste sur un appareil, fin d'une absence, documents envoyés à Paperless. Une action ne doit pas tenir sa transaction ouverte pendant l'appel ; ils viendront au lot 17 avec le chemin « sur validation ».
- **Les documents** : modifier un document demande une connexion récente selon son rangement (coffre ou non), ce que `recentAuth` ne sait pas dire ; ils suivront avec les envois de fichiers.
- **L'assistant, les automatisations, le worker** : ce sont les demandeurs « agent » et « system » ; ils passent aux actions dans la partie 3 du lot 17. Les agents externes (Claude Desktop, Claude Code) y passent déjà, par `gateway.ts`.
- Les Raccourcis de dépôt autres que tâches et homestead (note, document, santé, sport, Streameo), les notifications lues, les abonnements push et les réglages de l'IA (clé, prix).
