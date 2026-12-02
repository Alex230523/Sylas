# Lot 02 — Mails et IA (+ méga hub)

- **Branche** : `lot-02-mails-ia` (partie de `main` après la fusion des lots 00 et 01 ; elle contient aussi la maintenance de décembre, pull request n° 25)
- **Livré le** : 2 décembre 2026, pour recette
- **Modules** : Mails + tri IA (difficulté 4/5, urgence 5/5), Assistant SYLAS (4/5, 4/5), Centre d'automatisations (3/5, 4/5), Méga hub business (3/5, 4/5)
- **Plan directeur** : « Mails : boîte unifiée Outlook + Gmail, classement par contexte et type, résumé, échéance extraite, brouillon. Assistant : orbe et voix, chat, briefing du matin, revue du dimanche, actions en langage naturel validées. Automatisations : règles quand… alors… avec interrupteur, journal et bouton tester. Méga hub : tâches et demandes de Powerchair Manager, Prêt, Volte et futures apps via le contrat SYLAS. »
- **Choix d'Alex au démarrage** : méga hub **SYLAS + Powerchair Manager** (le contrat côté SYLAS et son implémentation dans Powerchair Manager ; Prêt et Volte ensuite) ; **voix gratuites** (navigateur sur le Mac, Siri sur l'iPhone) ; Alex **est administrateur** du Workspace de Prêt (le runbook y fait approuver l'application) ; les pull requests de Dependabot **triées** (reprises dans la pull request n° 25).

## Périmètre livré

| Fonction                                                                                        | Où dans le code                                                                                | Où dans l'interface                              |
| ----------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- | ------------------------------------------------ |
| Passerelle Claude : clé, plafond mensuel, masquage, usages et modèles, journal sans contenu     | `src/ai/gateway.ts`, `claude.ts`, `models.ts`, `redact.ts`, `untrusted.ts`, `settings.ts`      | Réglages › IA                                    |
| Boîtes Gmail, Workspace et Outlook (OAuth, archive locale, changements seulement)               | `src/connectors/gmail.ts`, `outlook.ts`, `oauth.ts`, `mail-accounts.ts`, `src/domains/mail/*`  | Réglages › Mails                                 |
| Tri des mails : règles puis Claude Haiku sans outil (type, urgence, contexte, résumé, échéance) | `src/domains/mail/triage.ts`, `src/ai/prompts/triage-mail.ts`                                  | `/mails` (vues, comptes, recherche)              |
| Fiche d'un mail : HTML isolé, tri corrigé, éléments liés, réponse proposée puis envoyée         | `src/domains/mail/html.ts`, `drafts.ts`, `outbox.ts`, `src/ai/prompts/draft-reply.ts`          | `/mails/[id]`                                    |
| Colis et retours, digest des newsletters                                                        | `src/domains/mail/parcels.ts`, `digest.ts`                                                     | `/mails?vue=commandes`, `/mails/digest`, cockpit |
| Jeu de test du tri (100 mails fictifs + corrections d'Alex)                                     | `src/ai/eval/*`, `scripts/ai-eval.ts`                                                          | Console : `npm run ai:eval`                      |
| Assistant : chat, outils de lecture, propositions validées, contamination                       | `src/domains/assistant/chat.ts`, `tools.ts`, `proposals.ts`, `src/ai/prompts/assistant.ts`     | `/assistant`, carte « À valider » du cockpit     |
| Voix gratuites : dictée et lecture du navigateur, orbe                                          | `src/components/assistant/chat.tsx`                                                            | `/assistant`, « Écouter » du briefing            |
| « Dis Siri, SYLAS » (jeton de portée « assistant »)                                             | `src/app/api/assistant/siri`, `src/domains/tasks/capture.ts` (portées)                         | Réglages › Raccourcis iOS                        |
| Textes de SYLAS : briefing du matin, revue du dimanche, digest, point hebdo ; météo             | `src/domains/assistant/briefings.ts`, `weather.ts`, `src/domains/hub/weekly.ts`                | Cockpit, `/assistant/textes`, `/hub`             |
| Centre d'automatisations : 16 règles, horaires, essai à blanc, lancer maintenant, règles d'Alex | `src/automations/engine.ts`, `catalog.ts`, `builtin.ts`, `rules.ts`, `schedule.ts`, `store.ts` | `/automatisations`                               |
| Méga hub : contrat SYLAS v1.0, applications, indicateurs, fermeture validée                     | `packages/contrat-sylas/`, `src/connectors/sylas-contract*`, `src/domains/hub/*`               | `/hub`, Réglages › Méga hub                      |
| Activité GitHub (lecture seule)                                                                 | `src/connectors/github.ts`                                                                     | `/hub`, Réglages › Méga hub                      |
| Cockpit : briefing et météo, à valider, mails à traiter, colis, méga hub                        | `src/app/(owner)/page.tsx`                                                                     | `/`                                              |

## Décisions prises dans ce lot

- [ADR 0017](../decisions/0017-ia-claude.md) — Claude par l'API (sans SDK), derrière une passerelle unique : clé, plafond mensuel, masquage, usages, journal sans contenu, jeu de test du tri.
- [ADR 0018](../decisions/0018-mails.md) — Mails par l'API Gmail et Microsoft Graph, OAuth avec l'application d'Alex, archive locale, tri sans outil, HTML isolé, boîte d'envoi.
- [ADR 0019](../decisions/0019-assistant.md) — L'assistant lit et propose, Alex valide ; une conversation qui a lu un contenu externe ne propose plus rien.
- [ADR 0020](../decisions/0020-automatisations.md) — Centre d'automatisations : règles de SYLAS en code, règles d'Alex en données, état et journal en base, essai à blanc.
- [ADR 0021](../decisions/0021-contrat-sylas.md) — Le contrat SYLAS : SYLAS va chercher, chaque application expose cinq routes, fermeture idempotente.
- [ADR 0022](../decisions/0022-voix-gratuites.md) — Voix gratuites : navigateur sur le Mac, Siri sur l'iPhone.
- Les jetons des Raccourcis ([ADR 0015](../decisions/0015-jetons-de-capture.md)) ont désormais une **portée** : « capture » (lot 1) ou « assistant ».
- Les automatisations du lot 1 (modèles de préparation, échéances récurrentes) deviennent des règles du centre ; la tâche `task-automations` du worker disparaît.

## Modèle de données

- **0010_ai_assistant** : `ai_settings` (une ligne : clé chiffrée et ses 4 derniers caractères, plafond, lieu de la météo), `ai_calls` (un appel : usage, modèle, jetons, coût, durée, état ; jamais le contenu), `assistant_conversations`, `assistant_messages`, `ai_proposals`, `briefings` (un texte par type et par période).
- **0011_mail** : `oauth_apps` (application Google ou Microsoft d'Alex, secret chiffré), `oauth_states` (aller-retour OAuth, 10 minutes), `mail_messages` (archive locale), `mail_triage`, `mail_drafts`, `mail_outbox`, `parcels`.
- **0012_automations** : `automation_rules`, `automation_runs`.
- **0013_hub** : `hub_tasks`, `hub_requests`, `hub_metrics`, `hub_outbox`, `github_activity`.
- Nouveaux types d'éléments : `parcel` (Colis) ; `mail`, `app_task` et `app_request` reçoivent enfin leurs tables. Nouveaux événements : `mail.*`, `parcel.updated`, `ai.proposal_*`, `assistant.briefing_created`, `hub.*`, `automation.rule_failed` ; nouvelles actions d'audit : `ai.*`, `mail.*`, `hub.*`, `automations.*`.

Détail par table : [ARCHITECTURE.md](../ARCHITECTURE.md#modèle-de-données-lot-02) et les README de [src/domains/mail](../../src/domains/mail/README.md), [src/domains/assistant](../../src/domains/assistant/README.md), [src/domains/hub](../../src/domains/hub/README.md), [src/automations](../../src/automations/README.md), [src/ai](../../src/ai/README.md).

## Côté Powerchair Manager

Le contrat est implémenté dans Powerchair Manager par une pull request séparée de son dépôt ([n° 174](https://github.com/Alex230523/Powerchair-Manager/pull/174)), **en lecture seule** (capacités `tasks`, `requests`, `metrics`, pas `close_task`) :

- **tâches** = le « À faire » de la console de PCM, une par règle et par organisation (« Facture en retard : Club X », demande RGPD hors délai en urgent…), passées à « faite » quand le cas est réglé dans PCM ;
- **demandes** = les tickets de support (objet, état, priorité, auteur), jamais leurs messages ni les adresses e-mail ; un ticket « données personnelles » arrive sans objet ni auteur ;
- **indicateurs** = clubs, fédérations, comptes actifs, joueurs, matchs, tickets, RGPD hors délai, factures en retard, facturé du mois.

La clé se crée dans la console de PCM (onglet Opérateurs, propriétaires seulement). Une fois la pull request fusionnée et déployée, Alex branche PCM dans Réglages › Méga hub ([runbook](../runbooks/brancher-une-app.md)). « Fermer dans l'app » n'apparaît donc pas pour PCM : une tâche se règle dans sa console. Prêt et Volte suivront le même chemin.

## Ce qui n'est volontairement pas dans ce lot

- **Serveur MCP** (Claude Desktop / Claude Code à travers Tailscale) : il ouvrirait un nouvel accès à toutes les données, avec son propre modèle de jetons et d'audit ; l'assistant couvre l'usage quotidien. À reprendre dans un lot suivant.
- **n8n** : les règles du centre couvrent les besoins décrits ; un service de plus sur le NAS n'apporterait rien aujourd'hui.
- **Photo d'un ticket** dans les captures : avec Documents (lot 3). Les captures texte et lien sont rangées par l'IA (« Tri des captures »).
- **Pièces jointes** des mails : décrites, pas téléchargées (Documents, lot 3). **Fiche CRM** des demandes d'utilisateurs : lot 3.
- **Revue du dimanche** : dépenses (lot 4) et charge d'entraînement (lot 5) arriveront avec leurs modules ; le briefing du matin de même pour les prises du jour (lot 3) et la séance prévue (lot 5).
- **Méga hub** : finances, documents et échéances des applications avec leurs lots ; Prêt et Volte quand leur implémentation du contrat sera prête.
- **Mot d'éveil « SYLAS »** (micro toujours à l'écoute) : avec Home Assistant (lot 9).

## Limites connues

- Une application Google « en test » coupe l'accès au bout de 7 jours : il faut la **publier** (l'avertissement « application non validée » reste, c'est normal pour un usage personnel).
- Le secret d'une application Microsoft expire au plus tard après 24 mois (rappel 30 jours avant par « Secrets qui expirent »).
- Au premier import, seuls les mails des 7 derniers jours passent par l'IA ; les plus anciens sont archivés sans tri (un clic « Trier avec l'IA » par mail si besoin).
- La dictée du navigateur n'est pas forcément locale (Chrome : serveurs de Google ; Safari : Apple). Taper reste possible.
- Une conversation de l'assistant qui a lu un mail ne propose plus rien : ouvrir une nouvelle conversation pour la demande suivante.
- Les prix de Claude sont codés dans `src/ai/models.ts` (relevés le 1er novembre 2026) : à mettre à jour si Anthropic les change, sinon le plafond se trompe.
- Le moteur d'automatisations lit le journal derrière la plus vieille transaction ouverte : une synchronisation longue (5 minutes au plus) retarde les règles d'autant.

## Recette

Liste complète : [VERIFICATION-02.md](../recette/VERIFICATION-02.md).
