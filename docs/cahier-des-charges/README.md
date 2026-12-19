# Cahier des charges

Cahier des charges **vivant** de SYLAS, tiré du plan directeur « SYLAS — Plan directeur » (30 et 31 octobre 2026, premier jet sous le nom JARVIS) et de la maquette « SYLAS — Cockpit HUD ». Un fichier par module ; chaque fichier est complété au début du lot du module (tables, événements, écrans, critères de recette) puis tenu à jour.

## En une phrase

SYLAS est l'application personnelle d'Alex, hébergée sur son NAS UGREEN et joignable de partout uniquement par son VPN privé : une seule base relie tous ses domaines ; Claude trie, résume et propose, et Alex valide.

## Les dix décisions de base

1. **Même stack que Parasport Manager** : Next.js 16, React 19, TypeScript strict, PostgreSQL 18, Better Auth, Vitest, Playwright ([ADR 0001](../decisions/0001-stack-et-methode.md)).
2. **Un cœur indépendant du framework** : la logique métier en TypeScript pur ([ADR 0002](../decisions/0002-coeur-independant.md)).
3. **Design neuf** : futuriste, moderne, épuré, distinct de PCM ([DESIGN.md](../DESIGN.md)).
4. **Chez Alex, invisible depuis Internet, joignable de partout** : Docker sur le NAS, Tailscale, aucun port ouvert ([ADR 0009](../decisions/0009-hebergement-nas-tailscale.md)).
5. **Une seule source de vérité** : la base PostgreSQL du NAS ; les services externes restent où ils sont, des connecteurs les synchronisent ([ADR 0006](../decisions/0006-connecteurs.md)).
6. **Tout est relié** : chaque élément peut être lié à n'importe quel autre et porte un contexte ([ADR 0004](../decisions/0004-elements-et-liens.md)).
7. **Construire le cœur, brancher le reste** : SYLAS code le cockpit, les tâches, le CRM, le tri des mails, le Hall of Fame, les voyages, le Homestead ; il branche Actual Budget, Immich, Paperless-ngx, Home Assistant et Streameo.
8. **L'IA propose, Alex valide** : tout ce qui sort de SYLAS (envoyer, supprimer, payer) attend un clic.
9. **La méthode PCM** : cahier des charges vivant, lots, recette, évolutions, plus des fiches de décision (ADR).
10. **Données portables** : export complet à tout moment en formats ouverts (JSON, Markdown, ICS, CSV).

## Les 20 modules

Difficulté : 1 = un week-end, 5 = plusieurs semaines avec une partie risquée. Urgence : 5 = utilisé chaque jour, à faire en premier. Le catalogue technique (identifiants, interrupteurs) est dans `src/lib/modules/registry.ts`.

| Module                                             | Lot                | Difficulté | Urgence | État                           |
| -------------------------------------------------- | ------------------ | ---------- | ------- | ------------------------------ |
| [Socle et sécurité](socle.md)                      | 0                  | 4          | 5       | Livré, en recette (lot 00)     |
| [Cockpit](cockpit.md)                              | 1, puis chaque lot | 2          | 5       | Livré, en recette (lot 01)     |
| [Agenda](agenda.md)                                | 1                  | 3          | 5       | Livré, en recette (lot 01)     |
| [Tâches](taches.md)                                | 1                  | 3          | 5       | Livré, en recette (lot 01)     |
| [Mails + tri IA](mails.md)                         | 2                  | 4          | 5       | Livré, en recette (lot 02)     |
| [Messages](messages.md)                            | 2                  | 3          | 4       | Livré, en recette (19/12/2026) |
| [Assistant SYLAS](assistant.md)                    | 2, puis chaque lot | 4          | 4       | Livré, en recette (lot 02)     |
| [Centre d'automatisations](automatisations.md)     | 2                  | 3          | 4       | Livré, en recette (lot 02)     |
| [Méga hub business](mega-hub.md)                   | 2                  | 3          | 4       | Livré, en recette (lot 02)     |
| [CRM perso/pro](crm.md)                            | 3                  | 3          | 4       | Livré, en recette (lot 03)     |
| [Santé](sante.md)                                  | 3                  | 2          | 3       | Livré, en recette (lot 03)     |
| [Documents et admin](documents.md)                 | 3                  | 2          | 3       | Livré, en recette (lot 03)     |
| [Finances](finances.md)                            | 4                  | 4          | 3       | Livré, en recette (lot 04)     |
| [Sport](sport.md)                                  | 5                  | 3          | 3       | Livré, en recette (lot 05)     |
| [Journal et habitudes](journal.md)                 | 5                  | 2          | 2       | Livré, en recette (lot 05)     |
| [Hall of Fame et objectifs](hall-of-fame.md)       | 6                  | 3          | 2       | Livré, en recette (lot 06)     |
| [Voyages et souvenirs](voyages.md)                 | 6                  | 4          | 2       | Livré, en recette (lot 06)     |
| [Notes](notes.md)                                  | 7                  | 4          | 3       | Livré, en recette (lot 07)     |
| [Homestead](homestead.md)                          | 7                  | 3          | 2       | Livré, en recette (lot 07)     |
| [Inventaire digital](inventaire.md)                | 8                  | 2          | 2       | Livré, en recette (lot 08)     |
| [Maison connectée et Streameo](maison-streameo.md) | 9                  | 3          | 1       | Livré, en recette (lot 09)     |
| [Budget](budget.md)                                | 13                 | 2          | 4       | Livré, en recette (lot 13)     |
| [Intégrations : fiche et statuts](integrations.md) | 13, puis 20        | 1          | 3       | Fiche livrée (lot 13)          |

## Automatisations

Trente-huit automatisations, chacune décrite dans le fichier de son module. Chacune devient une règle du [centre d'automatisations](automatisations.md), avec son interrupteur et son journal : celles des lots 0 à 5 sont livrées (31 règles dans le centre, plus « Santé du système », le tri des mails et les synchronisations réglés ailleurs). Les plus utiles au quotidien : briefing du matin, mail → tâche, préparation des événements, suivi des réponses.

## Connecteurs et limites connues

| Source                                               | Connecteur                               | Lot        | À savoir                                                                                                |
| ---------------------------------------------------- | ---------------------------------------- | ---------- | ------------------------------------------------------------------------------------------------------- |
| Apple Calendar, contacts                             | iCloud CalDAV / CardDAV                  | 1, 3       | Mot de passe d'application, double authentification Apple obligatoire                                   |
| Calendrier Parasport Manager                         | Abonnement                               | 1          | Matchs et entraînements Tigerstorm                                                                      |
| Outlook perso                                        | Microsoft Graph (OAuth)                  | 2          | —                                                                                                       |
| Gmail (Tigerstorm), Workspace (Prêt)                 | API Gmail (OAuth)                        | 2          | Application à publier (sinon jetons de 7 jours) ; l'administrateur du Workspace doit l'autoriser        |
| Apps du méga hub                                     | Contrat SYLAS                            | 2          | SYLAS interroge les apps, rien n'entre sur le NAS                                                       |
| Paperless-ngx, Actual Budget, Immich, Home Assistant | API locales                              | 3, 4, 6, 9 | Sur le NAS                                                                                              |
| Banques                                              | Enable Banking (PSD2)                    | 4          | Consentement d'environ 180 jours ; souvent 90 jours d'historique : importer l'historique complet en CSV |
| Courtiers                                            | Import CSV / relevés par mail            | 4          | Hors open banking                                                                                       |
| Apple Santé                                          | Health Auto Export → SYLAS par Tailscale | 5          | Pas d'API en ligne ; toute montre qui écrit dans Apple Santé convient ; l'iPhone envoie déverrouillé    |
| Strava                                               | API Strava (application d'Alex, OAuth)   | 5          | Affichage seulement, 7 jours au plus, jamais chez Claude ; abonnement Strava du développeur depuis 2026 |
| Basic-Fit                                            | Raccourci iOS à l'arrivée                | 5          | Pas d'API publique ; le Raccourci note l'arrivée, la montre confirme la séance                          |
| Claude                                               | API Anthropic                            | 2          | Haiku pour le tri, Sonnet pour l'assistant ; plafond de dépense mensuel                                 |

Le centre des connecteurs (livré au lot 0) affiche ce catalogue et l'état de chaque connecteur branché.

## Claude intégré (lot 2)

| Accès                        | Comment                                            | Pour quoi                                                                     |
| ---------------------------- | -------------------------------------------------- | ----------------------------------------------------------------------------- |
| Tâches de fond               | Le worker appelle l'API Claude                     | Tri des mails, briefing, revue du dimanche, catégorisation, carnets de voyage |
| Chat dans SYLAS              | Claude utilise les fonctions de SYLAS comme outils | Questions sur la vie d'Alex, actions en langage naturel validées              |
| Claude Desktop / Claude Code | Serveur MCP local à travers Tailscale (`mcp/`)     | Gros travaux : dossier de subsides, plan de voyage, revue trimestrielle       |
| App Claude sur iPhone        | —                                                  | Pas tant que SYLAS reste fermé à Internet (voulu)                             |

Coût estimé : 5 à 6 $ par mois, borné par un plafond réglable dans Réglages › IA ([ADR 0017](../decisions/0017-ia-claude.md)). Qualité : 100 mails fictifs déjà classés servent de jeu de test (`npm run ai:eval`, plus les corrections d'Alex) ; un changement de prompt ou de modèle doit atteindre les seuils avant d'être activé. Livré au lot 2 : tâches de fond et chat (avec « Dis Siri, SYLAS ») ; le serveur MCP pour Claude Desktop / Claude Code est reporté.

## Migration depuis Notion

Par l'API officielle de Notion ; l'espace Notion passe ensuite en archive en lecture seule.

| Contenu Notion                                                       | Destination dans SYLAS                     | Lot                              |
| -------------------------------------------------------------------- | ------------------------------------------ | -------------------------------- |
| Areas (Life Areas)                                                   | Contextes                                  | 0 (à la main pendant la recette) |
| Task Manager, Projects & Tasks                                       | Tâches et projets                          | 1                                |
| Listes Urgent, To Do later et Lore                                   | Tâches, « un jour peut-être », bucket list | 1                                |
| Finance Tracker (Incomes, Expenses)                                  | Pas importé (choix d'Alex, lot 4)          | —                                |
| Habits Tracker                                                       | Habitudes                                  | 5                                |
| Daily Journal                                                        | Pas importé (choix d'Alex, lot 5)          | —                                |
| Resources & Notes, Citation du jour                                  | Notes, cockpit                             | 7                                |
| Repertory : Rooms - Homestead, Catégories élément, Plantes et Nature | Homestead                                  | 7                                |
| Library, Wishlist                                                    | Inventaire                                 | 8                                |

## Budget

Matériel au départ : environ 1 150 à 1 260 € (NAS DXP4800 Plus, deux disques de 4 To en RAID 1, onduleur). Fonctionnement : une dizaine d'euros par mois (API Claude ~5–6 $, Storage Box BX11 ~3,87 € TVAC, Health Auto Export, Tailscale gratuit), sous le plafond de 30 €.

## Points ouverts (au 31 octobre 2026)

- ~~Alex est-il administrateur du Workspace de Prêt ?~~ Oui (réponse d'Alex au démarrage du lot 02) : il y autorise l'application SYLAS ([runbook](../runbooks/brancher-gmail.md)).
- Coût du mode restreint d'Enable Banking et présence de toutes les banques d'Alex (lot 4).
- Retours d'Alex sur la maquette grand écran avant la version iPhone.
