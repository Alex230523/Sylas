# Lot 15 — Couche d'actions et autorisation commune

- **Branche** : `lot-15-actions`
- **Livré le** : 16 décembre 2026, pour recette
- **Décision** : [ADR 0045](../decisions/0045-couche-d-actions.md), avec la matrice d'autonomie de l'[ADR 0050](../decisions/0050-matrice-d-autonomie.md) et les membres de l'[ADR 0046](../decisions/0046-membres-et-espaces-partages.md)
- **Pourquoi maintenant** : les proches (lot 16) et les agents (lot 17) demandent une règle d'autorisation écrite une fois, au même endroit, pour toutes les portes.

## Ce qui change pour Alex

Rien à l'écran. Ce lot pose la fondation : SYLAS sait désormais **qui** demande une écriture (Alex, un Raccourci, un proche, une IA, son propre code) et décide au même endroit s'il en a le droit. Un refus s'inscrit au journal d'audit.

## Périmètre livré

| Fonction                                                                                                                                                                    | Où                                                   |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| Qui agit (`Principal`), déclaration d'une action, règle commune `authorize`                                                                                                 | `src/actions/action.ts`                              |
| `runAction` : entrée validée, autorisation, refus au journal (`action.denied`), une transaction par action                                                                  | `src/actions/run.ts`                                 |
| Catalogue : 14 actions (Tâches, entretien du sport, fenêtres de projet)                                                                                                     | `src/actions/registry.ts`, `tasks.ts`, `business.ts` |
| Porte des routes d'Alex : origine, session, corps JSON borné, action                                                                                                        | `src/server/actions.ts` (`ownerAction`)              |
| Routes migrées : `/api/tasks`, `/api/tasks/:id`, `/api/tasks/:id/plan`, `/api/tasks/quick`, `/api/capture` (Raccourci), `/api/sport/entretiens/:id/fait`, `/api/business/*` | `src/app/api/…`                                      |
| Règle ESLint : l'interface et la colle n'importent plus les fonctions d'écriture des modules migrés                                                                         | `eslint.config.mjs` (`writesGoThroughActions`)       |

## Règles

- **Alex** et **le code de SYLAS** peuvent tout. Un **jeton de Raccourci** ne peut que les actions de sa portée : la capture n'ajoute qu'une tâche « à trier », même si on lui demande autre chose. Un **proche** ne peut encore rien écrire (lot 16). Une **IA** suit la matrice : les tâches seule, l'agenda et l'argent sur validation (refusés tant que la validation n'est pas branchée, lot 17).
- Une entrée invalide répond `INVALID_INPUT` avant toute autorisation, sans rien écrire.
- Une action réussit ou échoue d'un bloc : l'entretien « fait » et sa tâche de rappel cochée partagent désormais une transaction (ils étaient écrits l'un après l'autre).

## Tests

- Unitaires : `tests/unit/actions.test.ts` (règle commune pour chaque genre de demandeur, catalogue).
- Intégration : `tests/integration/actions.integration.ts` (écriture et événement, annulation complète si l'action échoue en route, transaction de l'appelant, entrée invalide, refus au journal sans rien exécuter, jeton de capture).
- Bout en bout : les parcours existants des tâches, de la capture et des fenêtres passent par les nouvelles routes.

## Limites

- Les autres modules (mails, CRM, maison, notes, voyages…), le worker, les automatisations et les propositions de l'assistant écrivent encore directement : ils passent aux actions module par module (prochaines pull requests du lot).
- Row-Level Security (la seconde barrière de l'ADR 0046) viendra avec les membres, au lot 16.

## Deuxième partie : agenda, finances, budget, santé

- **Branche** : `lot-15-modules` — livrée le 16 décembre 2026, pour recette.
- **Catalogue** : 59 actions. 45 nouvelles : agenda (7), échéances récurrentes (3), finances (7), budget de SYLAS (4), santé (24). Fichiers : `src/actions/agenda.ts`, `finances.ts`, `health.ts`.
- **Routes migrées** : `/api/calendar/events/**`, `/api/calendar/outbox/:id/retry`, `/api/calendars/:id`, `/api/recurring-deadlines/**`, `/api/finances/transactions/**`, `/api/finances/budgets/:id`, `/api/finances/comptes`, `/api/finances/reglages`, `/api/budget/**`, `/api/medical/**`.
- **Ce qui change pour Alex** : rien à l'écran.
- **Politique des agents** (ADR 0050) : voir le tableau de `src/actions/README.md`. La santé est interdite à toute IA. Une IA classe une transaction seule, marquée « par Claude », donc annulable. Elle ne touche jamais à ses propres limites ni au plafond du budget.
- **Connexion récente** : l'action la déclare (`recentAuth`), la porte la vérifie. Toute la santé l'exige, sauf noter une prise.
- **Trousseau de chiffrement** : la porte le prête à l'action (`services.keyring`). Un appel sans trousseau échoue avant d'écrire.
- **Corrigé au passage** : une échéance récurrente n'émettait aucun événement. Elle émet maintenant `deadline.changed`, sans titre, dans la même transaction. `setBudgetContext` et `setAccountConsent` reçoivent la connexion comme le reste du cœur, et peuvent donc s'exécuter dans la transaction de l'action.
- **Laissé hors de cette partie** : les connexions de connecteurs (identifiants iCloud et Parasport Manager, mot de passe d'Actual). Ce sont des secrets avec leur propre chemin ; ils passeront aux actions avec les connecteurs (lot 20).

## Troisième partie : mails, CRM, page Maison

- **Branche** : `lot-15-mails-crm-maison` — livrée le 16 décembre 2026, pour recette.
- **Catalogue** : 82 actions. 23 nouvelles : mails (8), CRM (11), page Maison (4). Fichiers : `src/actions/mail.ts`, `crm.ts`, `home.ts`.
- **Routes migrées** : `/api/mails/:id` (traité), `/api/mails/:id/archive`, `/api/mails/:id/draft` (enregistrer, supprimer), `/api/mails/:id/send`, `/api/mails/:id/triage/**`, `/api/parcels/:id`, `/api/people/**` (sauf le message proposé par Claude), `/api/organizations/**`, `/api/interactions/:id`, `/api/relationships/:id`, `/api/address-books/:id`, `/api/contacts/outbox/:id/retry`, `/api/maison/favori`, `/api/maison/reglages`, `/api/maison/plan`, `/api/maison/relire`.
- **Ce qui change pour Alex** : rien à l'écran.
- **Politique des agents** (ADR 0050) : une IA peut préparer une réponse seule, mais l'envoyer attend Alex. Corriger le tri lui est interdit : c'est la vérité d'Alex, qui sert à évaluer le tri. Ce qui part dans les contacts iCloud attend Alex.
- **Corrigé au passage** : quatre écritures des mails n'émettaient aucun événement. Il s'agit de « traité », du brouillon (enregistré, proposé par Claude, supprimé) et de la relance du tri. Elles émettent maintenant `item.updated`, sans contenu, dans la même transaction. `refreshHome` reçoit une connexion (`Queryable`).
- **Laissé hors de cette partie, exprès** :
  - les connexions des boîtes mail et de Home Assistant (des secrets, lot 20) ;
  - les appels à l'IA : brouillon proposé, message suggéré ;
  - les gestes sur un appareil et la fin d'une absence. Ils appellent un service extérieur avant d'écrire, et une action ne doit pas tenir sa transaction ouverte pendant un appel réseau. Ils passeront aux actions au lot 17, avec le chemin « sur validation ».

## Quatrième partie : notes, voyages, journal, Hall of Fame

- **Branche** : `lot-15-notes-voyages` — livrée le 16 décembre 2026, pour recette.
- **Catalogue** : 122 actions. 40 nouvelles : notes (5), voyages (15), journal (7), Hall of Fame (13). Fichiers : `src/actions/notes.ts`, `travel.ts`, `journal.ts`, `hall-of-fame.ts`.
- **Routes migrées** : `/api/notes/**`, `/api/voyages/**` (sauf la connexion d'Immich, un secret), `/api/journal/**`, `/api/hall-of-fame/**`.
- **Ce qui change pour Alex** : rien à l'écran.
- **Politique des agents** (ADR 0050) :
  - le journal est le texte intime d'Alex : une IA n'y écrit jamais et ne coche pas une habitude à sa place ;
  - écrire une note, préparer un voyage, ranger un billet se font seuls ;
  - ce qui dit ce qu'Alex a accompli (trophée, ligne cochée, objectif) et tout retrait attendent sa validation.
- **Corrigé au passage** : relancer le compte rendu d'un mémo n'émettait aucun événement ; il émet maintenant `item.updated` dans la même transaction. `rereadTripPhotos` reçoit une connexion (`Queryable`).

## Cinquième partie : sport, inventaire

- **Branche** : `lot-15-sport-inventaire` — livrée le 16 décembre 2026, pour recette.
- **Catalogue** : 173 actions. 51 nouvelles : sport (22), inventaire (29). Fichiers : `src/actions/sport.ts`, `inventory.ts`.
- **Routes migrées** : `/api/sport/**` (sauf Strava, un secret) et `/api/inventaire/**`. Restent à part, exprès :
  - l'ajout d'un livre par son ISBN et le scan d'une étagère : ils interrogent Open Library avant d'écrire ;
  - la proposition de rangement : elle ne fait que lire.
- **Ce qui change pour Alex** : rien à l'écran.
- **Politique des agents** (ADR 0050) :
  - préparer (rotation, compétences, matériel, objets, livres, étagères) se fait seul ;
  - déclarer une séance à la place d'Alex est interdit ;
  - les objectifs, un prêt, une envie obtenue, le rangement complet et tout retrait attendent sa validation.
- **Photos et couvertures** : elles passent par `ownerUploadAction` ; l'action vérifie les octets du fichier.
- **Corrigé au passage** : la couleur des dos des livres n'émettait aucun événement ; elle émet maintenant `item.updated` pour chaque livre, dans une seule transaction.

## Sixième partie : homestead

- **Branche** : `lot-15-homestead` — livrée le 16 décembre 2026, pour recette.
- **Catalogue** : 218 actions. 45 nouvelles, dans `src/actions/homestead.ts`.
- **Routes migrées** : `/api/homestead/**`, plus le Raccourci « Pour le Homestead » (`/api/capture/homestead`). Le jeton de ce Raccourci a sa propre portée, « homestead » : la couche d'actions ne lui ouvre que le dépôt d'une trouvaille.
- **Ce qui change pour Alex** : rien à l'écran.
- **Politique des agents** (ADR 0050) :
  - une IA travaille seule sur le projet, comme un architecte : espaces, éléments, plantes, annonces, trouvailles, plan 3D, réseaux, entretiens à prévoir ;
  - les critères, le terrain, la disposition des étagères, un entretien déclaré fait et tout retrait attendent Alex ;
  - valider une trouvaille proposée lui est interdit : ce serait trancher sa propre proposition.
- **Changé** : « entretien fait » du sport (`sport.maintenance_done`) passe d'« autonome » à « sur validation ». Dire qu'un entretien est fait, c'est déclarer ce qu'Alex a fait, comme pour le homestead.
- **Déplacé** : la vérification « partie planifiée » des étapes types quitte la route pour l'action (aucune logique dans `src/app`).

## Septième partie : organisation et petits modules

- **Branche** : `lot-15-reglages` — livrée le 16 décembre 2026, pour recette.
- **Catalogue** : 242 actions. 24 nouvelles : projets, catégories et modèles de tâches, contextes, liens, modules (`organization.ts`), méga hub (`hub.ts`), citations, liste des courses, Streameo.
- **Ce qui change pour Alex** : rien à l'écran.
- **Logique sortie de `src/app`** : créer ou défaire un lien écrivait son audit dans la route ; c'est maintenant l'action qui le fait, dans sa transaction.
- **Corrigé au passage** : les catégories et les modèles de tâches, et l'état d'une demande du hub, n'émettaient aucun événement. Ils émettent maintenant `task_category.changed`, `task_template.changed` et `hub.request_status_changed`, sans nom, dans la même transaction.
- **Ce qui reste hors des actions** : voir « Pas encore migré » dans `src/actions/README.md` (connexions et secrets, appels extérieurs, documents, assistant et automatisations).

## Retour arrière

Revenir au commit précédent : les routes rappellent le cœur directement. Aucune migration de base (le nouveau type d'événement `deadline.changed` reste lisible dans le journal).
