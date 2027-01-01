# Centre d'automatisations

| Lot | Difficulté | Urgence | État                       | Identifiant       |
| --- | ---------- | ------- | -------------------------- | ----------------- |
| 2   | 3/5        | 4/5     | Livré, en recette (lot 02) | `automatisations` |

Toutes les automatisations du plan (38) deviennent des règles « quand… alors… » visibles et maîtrisées.

## Fonctionnalités

- Règles « quand… alors… » avec interrupteur. — **Livré** : 31 règles de SYLAS (16 aux lots 1 et 2, 7 au lot 3, 3 au lot 4, 5 au lot 5) et les règles d'Alex ([ADR 0020](../decisions/0020-automatisations.md)).
- Journal d'exécution par règle. — **Livré** (état, résumé sans contenu, éléments touchés ; 180 jours).
- Bouton « Tester ». — **Livré** (essai à blanc dans une transaction annulée ; rien n'est gardé ni envoyé).
- « Lancer maintenant » et horaire modifiable d'une règle programmée. — **Livré**.
- Règles d'Alex sans code : déclencheur, conditions simples, et deux actions sûres (me prévenir, créer une tâche). — **Livré**.
- n8n en option pour les branchements ponctuels. — Pas maintenant : les règles du centre couvrent le besoin (voir [LOT-02](../lots/LOT-02.md)).

## Règles de SYLAS (lot 2)

| Règle                            | Quand                                                                     | Ce qu'elle fait                                                                                                                                                                              | Par défaut |
| -------------------------------- | ------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- |
| Briefing du matin                | Chaque jour à 6 h 30                                                      | Texte du jour (agenda, priorités, mails, colis, méga hub, météo) et notification ; depuis le lot 3, heures de prise, anniversaires et documents à renouveler ajoutés par SYLAS (hors Claude) | Allumée    |
| Revue du dimanche                | Dimanche à 18 h                                                           | Bilan de la semaine et ce qui arrive                                                                                                                                                         | Allumée    |
| Mail → tâche                     | Un mail est trié « à faire »                                              | Tâche avec l'échéance extraite, dans le contexte du mail, liée à lui                                                                                                                         | Allumée    |
| Colis et retours                 | Un mail de commande est trié ; chaque jour à 9 h                          | Colis suivi ; rappel 2 jours avant la fin du délai de retour (14 jours)                                                                                                                      | Allumée    |
| Demandes utilisateurs → tickets  | Un mail est trié comme demande d'un utilisateur                           | Demande dans le méga hub, liée au mail                                                                                                                                                       | Allumée    |
| Ranger les newsletters           | Un mail est trié « newsletter »                                           | Archive le mail chez le fournisseur (jamais supprimé) — agit hors de SYLAS                                                                                                                   | Coupée     |
| Newsletters en digest            | Vendredi à 17 h                                                           | Les newsletters de la semaine résumées en un texte                                                                                                                                           | Allumée    |
| En attente de réponse            | Mail envoyé avec « Suivre la réponse » ; mail reçu ; chaque jour à 9 h 15 | Suivi et tâche « en attente » ; relance préparée après le délai du projet (5 jours sinon) ; fermé quand tous ont répondu dans le fil, jamais sur une réponse automatique                     | Allumée    |
| Tâche fermée par l'action        | Réponse envoyée ; toutes les heures                                       | La tâche liée au mail passe à « fait » ; créneau d'agenda passé pour une tâche ouverte : SYLAS demande                                                                                       | Allumée    |
| Semaine planifiée                | Dimanche à 17 h                                                           | Propose des créneaux pour les tâches prioritaires de la semaine — à valider                                                                                                                  | Allumée    |
| Périodes de flow à remplir       | Chaque jour à 6 h 45                                                      | Propose des tâches du carnet pour les périodes de flow d'aujourd'hui et de demain qui ont de la place — à valider                                                                            | Allumée    |
| Tâche → créneau                  | Nouvelle tâche avec une durée                                             | Propose un créneau libre dans les 7 jours — à valider                                                                                                                                        | Coupée     |
| Tri des captures                 | Une capture arrive ; toutes les 30 min                                    | Claude range la note dictée ou partagée : titre net, contexte, échéance ; « à trier » s'il hésite                                                                                            | Allumée    |
| Point hebdo du méga hub          | Lundi à 7 h 30                                                            | Texte : état de chaque application et des dépôts GitHub                                                                                                                                      | Allumée    |
| Secrets qui expirent             | Chaque jour à 8 h                                                         | Prévient 30 jours avant l'expiration du secret d'une application OAuth                                                                                                                       | Allumée    |
| Événement → préparation et suivi | Toutes les 10 min                                                         | Modèles de tâches appliqués aux événements des 14 prochains jours (lot 1)                                                                                                                    | Allumée    |
| Échéances récurrentes            | Toutes les 10 min                                                         | Obligations datées → tâche quelques semaines avant (lot 1)                                                                                                                                   | Allumée    |

## Règles de SYLAS (lot 3)

| Règle                      | Quand                | Ce qu'elle fait                                                                                                              | Par défaut |
| -------------------------- | -------------------- | ---------------------------------------------------------------------------------------------------------------------------- | ---------- |
| Historique des échanges    | Toutes les 15 min    | Mails et rendez-vous reliés aux personnes du CRM par leurs adresses                                                          | Allumée    |
| Préparation de rendez-vous | Toutes les 10 min    | 45 à 75 min avant un rendez-vous avec une personne du CRM : notification qui ouvre sa fiche                                  | Allumée    |
| Relances CRM               | Chaque jour à 9 h    | Anniversaires du jour et personnes suivies sans nouvelles depuis leur délai : notification                                   | Allumée    |
| Anniversaire → cadeau      | Chaque jour à 8 h 30 | 3 semaines avant l'anniversaire d'une personne suivie : tâche « Cadeau pour … » avec ses idées                               | Allumée    |
| Rappels de prise et stock  | Toutes les 5 min     | Notification sans nom à l'heure d'un créneau ; stock bas → tâche « Racheter » et ligne de courses (une fois par épisode)     | Allumée    |
| Rappels de vaccin          | Chaque jour à 8 h 10 | 30 jours avant un rappel de vaccin : tâche, sans le nom du vaccin                                                            | Allumée    |
| Documents qui expirent     | Chaque jour à 8 h 20 | Quand le délai de rappel d'un document arrive : tâche « Renouveler » (sans titre pour la santé) ; ménage de la file d'import | Allumée    |

## Règles de SYLAS (lot 4)

| Règle                        | Quand                | Ce qu'elle fait                                                                                                        | Par défaut |
| ---------------------------- | -------------------- | ---------------------------------------------------------------------------------------------------------------------- | ---------- |
| Consentements bancaires      | Chaque jour à 8 h 30 | 14 jours avant la fin d'un accès bancaire, ou quand Actual demande de relier un compte : tâche avec la marche à suivre | Allumée    |
| Revue mensuelle des finances | Chaque jour à 8 h 40 | Première semaine du mois : tâche de 20 minutes « Revue des finances » (une par mois)                                   | Allumée    |
| Rappels fiscaux              | Chaque jour à 8 h 50 | Attestations, déclaration, épargne-pension : une tâche dans leur fenêtre, une fois par an                              | Allumée    |

## Règles de SYLAS (lot 5)

| Règle                                        | Quand                                                            | Ce qu'elle fait                                                                                                                                                                                                                                                                                     | Par défaut |
| -------------------------------------------- | ---------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- |
| Séance enregistrée seule                     | Une séance arrive (Apple Santé, arrivée confirmée, saisie)       | Records notés, médailles gagnées, objectifs mis à jour ; notifiés pour une séance de moins de 3 jours (un vieil historique ne sonne pas)                                                                                                                                                            | Allumée    |
| Séance adaptée à la forme                    | Chaque jour à 9 h, et dès que les mesures du matin arrivent      | Forme du jour calculée (sans Claude) ; un jour d'entraînement, version allégée proposée par une notification sans chiffre, une fois                                                                                                                                                                 | Allumée    |
| Entretien du matériel                        | Chaque jour à 8 h 05                                             | Vélo ou chaussures à l'intervalle d'un entretien : tâche de rappel ; la cocher remet le compteur à zéro                                                                                                                                                                                             | Allumée    |
| Courses Strava à garder                      | Chaque jour à 18 h                                               | Une course vue chez Strava, pas encore gardée, ne sera plus visible dans les 30 heures : une notification (sans nom ni distance, effacée au bout de 7 jours) renvoie vers « Importer des courses »                                                                                                  | Allumée    |
| Veille légale : contrôle de janvier manquant | Chaque jour à 9 h                                                | Aucun contrôle de la veille légale noté pour l'année : une notification à partir du 27 janvier, une seconde à partir du 10 février, plus rien après mars. SYLAS ne va rien chercher lui-même (ADR 0084). Sa carte dit si le contrôle de l'année est noté, et un bouton permet de le noter à la main |
| Habitudes cochées seules                     | Chaque jour à 22 h, et dès qu'une séance ou des mesures arrivent | Habitudes dont la règle est remplie (séance, nuit, pas, pleine conscience), aujourd'hui et hier ; une coche d'Alex n'est jamais touchée                                                                                                                                                             | Allumée    |
| Journal du soir                              | Chaque jour à 21 h 30                                            | La journée photographiée dans le journal ; si rien n'est écrit, une notification sans contenu                                                                                                                                                                                                       | Allumée    |

Réglées ailleurs (affichées en bas du centre) : Santé du système (Réglages › Notifications), Tri des mails (Réglages › Mails), Synchronisations (Connecteurs), Classement des transactions (Réglages › Finances).

## Données et connecteurs

Journal d'événements du socle (consommateur à curseur, sans trou) ; Claude pour les règles qui écrivent ou proposent ([ADR 0017](../decisions/0017-ia-claude.md)).

## Liens avec les autres modules

Tous les modules, par leurs événements ; les règles qui agissent hors de SYLAS passent par une proposition de l'assistant ([ADR 0019](../decisions/0019-assistant.md)).

## Notes

Une règle dont un module est coupé ne tourne pas (et la page le dit). Une règle en échec n'arrête ni les autres ni la lecture du journal ; Alex est prévenu une fois par jour et par règle.

## Règles de SYLAS (17 décembre 2026)

- **Rendez-vous perso rangés par cercle** (`casquettes-perso`, toutes les 30 minutes) : voir le [cahier de l'agenda](agenda.md). Seul `items.context_id` change ; l'événement `calendar.event_classified` (sous-casquette, « invité » ou « nom », jamais un nom de personne) marque le rendez-vous pour qu'il ne soit examiné qu'une fois.

## Contrat du module

Détail technique : [src/automations/README.md](../../src/automations/README.md).

- **Tables** (migration 0012) : `automation_rules` (état, horaire choisi, définition des règles d'Alex), `automation_runs` (journal, un passage par règle et par événement).
- **Événements émis** : `automation.rule_failed`, et ceux des actions des règles (`item.created`, `task.*`, `ai.proposal_created`, `assistant.briefing_created`, `mail.archive_requested`…).
- **Événements écoutés** : `mail.triaged`, `mail.received`, `mail.sent`, `task.captured`, `task.completed`, `item.created`, `parcel.updated`, `hub.request_received`, `calendar.change_conflicted`, `connector.sync_failed` ; lot 5 : `sport.workout_recorded`, `health.metrics_received`.
- **Écrans** : `/automatisations` (règles de SYLAS, mes règles, nouvelle règle, réglées ailleurs).
- **Routes** : `/api/automations` (créer), `/api/automations/[id]` (interrupteur, horaire, modifier, supprimer), `/run`, `/test`.
- **Worker** : `automations-events` (journal, réveil LISTEN), `automations-schedule` (chaque minute).
- **Tests** : `tests/unit/automations.test.ts` (horaires, règles d'Alex), `tests/integration/automations.integration.ts`, parcours E2E « automatisations ».
- **Recette** : [VERIFICATION-02.md](../recette/VERIFICATION-02.md).
