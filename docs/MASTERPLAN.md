# SYLAS — Masterplan 2.0 (fichier directeur)

Le point d'entrée court du projet : la mission, ce qui ne se négocie pas, où en est SYLAS et ce qui vient. Le détail vit ailleurs et n'est pas recopié ici : [ARCHITECTURE.md](ARCHITECTURE.md), [SECURITE.md](SECURITE.md), [cahier des charges](cahier-des-charges/README.md), [lots](lots/README.md), [décisions](decisions/README.md), [runbooks](runbooks/README.md).

## Mission

SYLAS est le système d'exploitation personnel d'Alex : il centralise, relie et analyse sa vie personnelle, professionnelle, associative, financière et matérielle, coordonne ses applications et fait travailler des agents IA sous son contrôle. Il doit durer des décennies sans dépendre d'un fournisseur, d'un modèle d'IA ou d'un hébergeur.

## Ce qui ne se négocie pas

1. **Rien ne repart de zéro** sans raison écrite et accord d'Alex ; rien d'existant n'est retiré sans son accord.
2. **Budget de fonctionnement : 10 € par mois au plus, TTC, IA comprise** ([ADR 0044](decisions/0044-budget-en-euros.md)). Aucune dépense ni abonnement sans l'accord d'Alex.
3. **Alex garde la main** : sur ses données (export, suppression), ses dépenses, ses décisions, les autorisations, les automatisations (qui s'arrêtent d'un geste), le fournisseur d'IA et l'hébergeur.
4. **Sécurité** : aucun port public sur le cockpit ; passkey et second facteur ; champs sensibles chiffrés ; une consigne lue dans un mail, un document ou une page n'autorise jamais rien ; aucune protection affaiblie pour une intégration.
5. **Honnêteté** : une intégration simulée ou prévue n'est jamais présentée comme fonctionnelle ; faits vérifiés, hypothèses et recommandations sont distingués.
6. **Méthode** : une branche par sujet, une pull request vers `main`, des tests et la documentation dans la même pull request, une recette signée avant le lot suivant.

## État (17 décembre 2026)

- Lots 00 à 12B livrés, en recette ; aucune recette signée, aucune intégration essayée avec un vrai compte.
- Lot 13 « Remise à plat » : budget en euros et réservation avant chaque appel à l'IA, prix des modèles en base, ADR 0043 à 0050, ce fichier.
- Lot 14 « Cloud-lite » : profils Compose pour le Mac et le serveur, sauvegarde sur Google Drive, runbooks d'installation ; SYLAS tourne sur le Mac d'Alex depuis le 15/12.
- Lot 15 « Couche d'actions » : qui agit, règle d'autorisation commune, refus au journal, une transaction par action ; Tâches, entretien du sport, fenêtres de projet, agenda, finances, budget, santé, mails, CRM, page Maison, notes, voyages, journal, Hall of Fame, sport, inventaire, homestead et organisation migrés (242 actions) ; restent les connexions, les appels extérieurs et l'assistant (lots 17 et 20), les autres modules suivent.
- Lot 16 « Proches » (partie 1) : Réglages › Proches, invitation à usage unique, cinq proches au plus, un seul propriétaire garanti par la base, passkey et second facteur pour chaque proche. Partie 2 : règle des espaces dans la couche d'actions et espace « Livres » (parcourir, demander un livre). Partie 3 : espace « Calendrier » (calendriers partagés par Alex, en lecture). Partie 4 : espace « Maison » (lumières, chauffage, volets, lecteurs ; jamais serrure, alarme, porte ni scène). Partie 5 : espace « Streameo » (profils reliés par Alex : reprise et historique du proche). Partie 6 : espace « Vacances » (voyages partagés : itinéraire, checklist, photos). Partie 7 : seconde barrière dans la base (rôle `sylas_member`, colonnes accordées, Row-Level Security). Lot 16 complet.
- Lot 14B « Interface » : menu latéral, couleurs des casquettes, page Aujourd'hui par moment de la journée, Réglages › Système, mode concentration ; intercalé pour ne pas renuméroter la suite.
- Demandes d'Alex du 17/12 (#97 à #104) : wishlist et bucket list partagées, iPhone et habitudes, interface (Projets à la place du méga hub, menus, grain, espacements), tâches détaillées et carnet de l'agenda, treks (archive Strava, Apple Santé, carte), périodes de flow, notes rangées par projet, zone « Déposer » et documents lus par Claude ([ADR 0052](decisions/0052-documents-lus-par-claude.md)).
- Lot 17 « Agents » (partie 1) : un agent = un jeton, ses modules (jamais santé, journal, finances), son débit, sa date de fin, son journal ; matrice d'autonomie appliquée par la couche d'actions (seul, sur validation par « À valider », interdit), écarts agent par agent, arrêt général ; API `/api/agents/v1` derrière Tailscale ; Réglages › Agents. Partie 2 : SYLAS sert le protocole MCP ; Claude Code s'y branche en HTTP, Claude Desktop par une extension `.mcpb` téléchargée depuis Réglages › Agents.
- Lot 18 « IA multifournisseur » : fournisseur neutre (Claude d'abord, Ollama en local), politique des données par catégorie (ce qui part se décide par la politique, pas par le masquage), modèle préféré et secours par usage dans Réglages › IA, jeu de test du tri sur un autre modèle ; sans réglage, rien ne change.
- Audit et plan complets : document « SYLAS — Masterplan 2.0 : audit, écarts et plan » (15/12/2026), tenu hors du dépôt.
- Lot 19 « Hors ligne v1 » : copie chiffrée sur l'appareil (tâches, agenda des 30 jours, notes récentes), page Hors ligne servie par le service worker sans réseau, opérations rejouables sans doublon au retour du réseau, conflit montré à Alex au lieu d'un écrasement.

- **Plan unique du 18 décembre** (45 étapes, maquettes M1 à M8) : suivi étape par étape dans [PLAN-UNIQUE.md](PLAN-UNIQUE.md), une étape à la fois sur le numéro donné par Alex. Étapes 01 à 26 fusionnées (19/12).
- **Chantier Communication V7 du 21 décembre** (Mails, Contacts, Messages et Agenda, dix étapes) : suivi dans [communication/](communication/README.md), une étape à la fois sur le numéro donné par Alex. Le plan unique est entièrement fusionné (étapes 01 à 45, 20/12).
- **Intégration Messages du 19/12** (travaux de Codex) : module Messages (Slack, relève Beeper du Mac, messages partagés), un seul agent Mac (Python), noms de migrations horodatés ([ADR 0054](decisions/0054-noms-de-migrations-horodates.md)) et règles communes des agents dans [AGENTS.md](../AGENTS.md). En revue ; aucun déploiement sans validation d'Alex.

## Décisions d'Alex (15 décembre 2026)

- **Hébergement** : le Mac (profil Local) pour les recettes du lot 14, puis un serveur Hetzner CX23 pour l'usage quotidien et les proches, puis le NAS ([ADR 0043](decisions/0043-profils-de-deploiement.md)).
- **Sauvegardes hors site** : Google Drive, par rclone, chiffrées par restic.
- **Point d'entrée public pour Dot et les agents cloud** : jamais par défaut ; la question revient après l'essai réel de Dot au lot 17 ([ADR 0047](decisions/0047-passerelle-des-agents.md)).
- **Proches** : cinq au plus ; espaces partagés Maison (avec ses intégrations), Streameo, Calendrier (événements communs, en consultation), Vacances (organisation complète des voyages partagés), Livres ([ADR 0046](decisions/0046-membres-et-espaces-partages.md)).

## Prochaines étapes

| Lot | Sujet                                                                                              | Décision                                                                                       |
| --- | -------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| 15  | Couche d'actions et autorisation commune                                                           | [0045](decisions/0045-couche-d-actions.md)                                                     |
| 16  | Proches et espaces partagés                                                                        | [0046](decisions/0046-membres-et-espaces-partages.md)                                          |
| 17  | Agents, MCP local, matrice d'autonomie, essai réel de Dot                                          | [0047](decisions/0047-passerelle-des-agents.md), [0050](decisions/0050-matrice-d-autonomie.md) |
| 18  | IA multifournisseur et politique des données                                                       | [0048](decisions/0048-ia-multifournisseur.md)                                                  |
| 19  | Hors ligne v1 : tâches, agenda, notes                                                              | [0049](decisions/0049-hors-ligne-v1.md)                                                        |
| 20  | Connecteurs, par paquets, après leur fiche ([integrations.md](cahier-des-charges/integrations.md)) | —                                                                                              |
| 21  | Stockage et versions                                                                               | —                                                                                              |
| 22  | Mémoire de SYLAS, agents spécialisés, workflows                                                    | —                                                                                              |
| 23  | Cockpit personnalisable ; migration vers le NAS dès qu'il est là                                   | [0043](decisions/0043-profils-de-deploiement.md)                                               |
