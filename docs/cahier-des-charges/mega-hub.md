# Méga hub business

| Lot | Difficulté | Urgence | État                       | Identifiant |
| --- | ---------- | ------- | -------------------------- | ----------- |
| 2   | 3/5        | 4/5     | Livré, en recette (lot 02) | `mega-hub`  |

Le prolongement des hubs de gestion de Parasport Manager, Prêt, Volte (et de toute future app), plus un espace Tigerstorm.

## Fonctionnalités

- Toutes les tâches et demandes des apps dans une seule liste, triable par urgence et par app, avec « ouvrir dans l'app ». — **Livré** (`/hub` : Tout, Tâches, Demandes ; grouper par application).
- Plan unique, étape 28 — vue de pilotage des projets : filtres actifs / en attente / archivés / favoris / tous et tri par prochaine échéance ou activité (dans l'adresse, gardés quand on ouvre puis ferme un projet), favoris d'abord, et sur chaque carte la prochaine action, le prochain rendez-vous, qui on attend, les mails à traiter, documents et contacts liés, la source et la fraîcheur des chiffres (« Powerchair Manager, lus il y a 9 min », « en erreur : derniers chiffres lus il y a … » ; sans application branchée, la ligne existante de la carte le dit seule). Statut et étoile se changent dans la fenêtre du projet, sans toucher à la casquette ; un projet en attente ou archivé quitte Aujourd'hui. — **Fait** (#153).
- Plan unique, étape 29 — cartes Mes projets : initiale colorée, sous-titre, trois chiffres avec courbe et écart sur 7 jours, 1 mois ou 1 an (écart seulement sur une série comparable, tiré de l'historique du hub), résumé depuis la dernière ouverture du projet, deux actions selon le projet et les modules ; seul l'en-tête ouvre le projet. — **Fait** (#154).
- Plan unique, étape 30 — fenêtre commune d'un projet : grande fenêtre arrondie sur voile gris, en-tête teinté avec croix, identité et profil, liens de contexte selon le profil et les modules, tableau Quoi / Échéance / Source / État (état calculé en mots), quatre indicateurs (application puis ce que SYLAS compte), notes repliées sous les indicateurs ; la page directe garde le même contenu. — **Fait** (#155).
- Plan unique, étape 31 — fenêtre de Tigerstorm : description écrite par Alex, classement de la saison et prochain match dans l'en-tête, ligne joueurs, coachs, matchs et présence raccordée à Parasport Manager (indicateurs `club.*`, « pas encore envoyé » sans eux) ; défraiements en année civile, jauges avec deux seuils réglables par plafond, projection seulement si fiable, une barre par année. — **Fait** (#156).
- Plan unique, étape 32 — finances du club (Tigerstorm) : compte du club (budget d'Actual de la casquette, jamais le compte perso) et saison, quatre tuiles, rentrées par origine, sponsors et subsides promis / accordés / encaissés, tranches attendues, rapport et renouvellement, rapprochement des versements avec les rentrées du compte (une rentrée ne compte qu'une fois), sources en pied. — **Fait** (#157).
- Plan unique, étape 33 — Prêt, activité et support : en-tête (domaine, lecture du hub, dernière version), quatre métriques (unités, propriétaires, revenus de l'année comparés à l'année d'avant, réservations), revenus de la société par trimestre (abonnements et commissions séparés, total = somme), propriétaires de lieux, demandes d'aide (délai, priorité, arrivée), rappels d'échéance, pull requests et échecs GitHub liés à leurs sources, sans fusion ; ce que le contrat n'expose pas est documenté. — **Fait**.
- Plan unique, étape 34 — Prêt, revenus personnels : versements de la société à Alex par exercice, brut / retenu / net, repères fiscaux datés et sourcés qui n'entrent dans un calcul qu'une fois validés, régime incertain signalé, exercice précédent, correction, rapprochement avec le compte personnel (jamais celui de la société). — **Fait**.
- Indicateurs de chaque application. — **Livré** (valeur, unité, période, tendance).
- Demandes des utilisateurs reçues par mail. — **Livré** (règle « Demandes utilisateurs → tickets », suivi Nouvelle → Fermée).
- Point hebdo rédigé par l'IA. — **Livré** (lundi 7 h 30).
- Activité GitHub. — **Livré** (lecture seule : pull requests, issues, exécutions des Actions, 60 jours).
- Agir dans une app (fermer une tâche) seulement après validation d'Alex. — **Livré** (« Fermer dans l'app », ou proposition de l'assistant), pour les applications qui annoncent la capacité `close_task` ; Parasport Manager est en lecture seule (ses tâches se règlent dans sa console).
- Finances, accès CRM, documents, échéances des apps. — Avec leurs lots (Finances : 4 ; CRM et Documents : 3).

## Données et connecteurs

API de chaque app par le **contrat SYLAS v1.0** ([ADR 0021](../decisions/0021-contrat-sylas.md), [spécification](../../packages/contrat-sylas/README.md), [runbook](../runbooks/brancher-une-app.md)) : Parasport Manager au lot 2, Prêt et Volte ensuite. Mails (demandes d'utilisateurs), GitHub (jeton en lecture seule).

## Automatisations

| Automatisation          | Déclencheur → résultat                                                                                                                                                                | Lot | État                                                           |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --- | -------------------------------------------------------------- |
| Méga hub synchronisé    | Toutes les 5 minutes → tâches, demandes et indicateurs de Parasport Manager, Prêt et Volte récupérés par leur API ; une tâche fermée dans SYLAS se ferme dans l'app, après validation | 2   | Livré (connecteur par application ; boîte d'envoi idempotente) |
| Point hebdo du méga hub | Lundi 7 h 30 → état de chaque application et des dépôts GitHub                                                                                                                        | 2   | Livré                                                          |

## Urgence d'une entrée

Poids de la priorité donnée par l'application × facteur d'échéance : en retard 3, aujourd'hui 2,5, dans 3 jours au plus 2, dans 7 jours au plus 1,5, sinon 1 ; une demande encore « nouvelle » compte 1,5 fois plus (`hubUrgency`, `src/domains/hub/hub.ts`, testée dans `tests/integration/hub.integration.ts`).

## Éléments

Types inscrits dans la table `items` (catalogue `src/lib/items/kinds.ts`) : `app_task` (Tâche d'app), `app_request` (Demande utilisateur).

## Liens avec les autres modules

Tâches, Mails (demandes reçues par mail), Assistant (lecture, proposition de fermeture), Cockpit (widget « Méga hub »), CRM (lot 3), Finances (lot 4).

## Notes

**Le contrat SYLAS** : chaque app expose une petite API standard (`/info`, `/tasks`, `/requests`, `/metrics`, `/tasks/{id}/close`), protégée par une clé propre à SYLAS (`sylas_app_…`), décrite par des schémas Zod partagés (`packages/contrat-sylas/contrat.ts`). SYLAS va chercher, l'app ne pousse rien. Une nouvelle app rejoint le méga hub quand Alex ajoute son adresse et sa clé dans SYLAS, sans toucher au code.

## Contrat du module

Détail technique : [src/domains/hub/README.md](../../src/domains/hub/README.md).

- **Tables** (migration 0013) : `hub_tasks`, `hub_requests`, `hub_metrics`, `hub_outbox`, `github_activity`.
- **Événements émis** : `hub.request_received`, `hub.request_status_changed`, `hub.task_close_requested`, `hub.task_closed`, `hub.task_close_failed`, plus `item.*` du socle et `connector.sync_*`.
- **Événements écoutés** : aucun directement (la règle « Demandes utilisateurs → tickets » écoute `mail.triaged`).
- **Écrans** : `/hub` (applications, indicateurs, liste, point hebdo, GitHub), Réglages › Méga hub, widget « Méga hub » du cockpit.
- **Routes** : `/api/hub/apps` (brancher une app), `/api/hub/github`, `/api/hub/tasks/[id]/close`, `/api/hub/requests/[id]` (suivi d'une demande reçue par mail).
- **Connecteurs** : `src/connectors/sylas-contract.ts` (+ `sylas-contract/client.ts`), `src/connectors/github.ts`, `src/connectors/hub-accounts.ts`.
- **Tests** : `tests/unit/assistant-hub.test.ts` (contrat), `tests/integration/hub.integration.ts` (fausse application, faux GitHub, urgence), parcours E2E « méga hub ».
- **Recette** : [VERIFICATION-02.md](../recette/VERIFICATION-02.md).
