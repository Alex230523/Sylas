# `src/ai` — Claude dans SYLAS (lot 2)

Tout ce qui parle à Claude : la passerelle unique, le client de l'API, les modèles et leurs prix, le masquage des données sensibles, l'encadrement des contenus externes, les réglages (clé, plafond), les prompts versionnés et le jeu de test du tri. Décisions : [ADR 0017](../../docs/decisions/0017-ia-claude.md), [ADR 0044](../../docs/decisions/0044-budget-en-euros.md) (budget en euros, réservation, prix en base).

## Fichiers

| Fichier                       | Rôle                                                                                                                                                                                                                                                                                                                                                 |
| ----------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `gateway.ts`                  | **La** porte vers Claude : clé → réservation du pire coût sous verrou (plafond en euros, `budget.ts`) → masquage → appel avec le modèle de l'usage → `ai_calls` (coût en dollars et en euros) + audit, sans contenu, et libération de la réservation dans la même transaction. `callClaude`, `callClaudeJson` (sorties structurées validées par Zod) |
| `claude.ts`                   | Client HTTP minimal de l'API Messages (`fetch` + Zod, sans SDK), essais automatiques (429 avec retry-after, 5xx, 529, coupures)                                                                                                                                                                                                                      |
| `models.ts`                   | Modèles (Haiku, Sonnet, Opus 5.5), grille de prix de secours (`DEFAULT_PRICES`), coût d'un appel et coût maximal avant l'appel pour une grille donnée, réflexion par modèle, **usages**                                                                                                                                                              |
| `redact.ts`                   | Masquage : IBAN (modulo 97), cartes (Luhn), registre national belge, carte d'identité belge, passeport — fichier pur                                                                                                                                                                                                                                 |
| `untrusted.ts`                | `untrusted(balise, texte)` : contenu externe entre balises, fausses balises neutralisées, caractères invisibles retirés — fichier pur                                                                                                                                                                                                                |
| `settings.ts`                 | Table `ai_settings` : clé chiffrée (ou du serveur), lieu de la météo ; dépense du mois (dollars et euros) ; derniers appels. Le plafond n'y est plus (lot 13)                                                                                                                                                                                        |
| `budget.ts`                   | Lot 13 (ADR 0044) : réglages du budget en euros, plafond de l'IA réellement appliqué (part de l'IA et ce que laissent les coûts fixes), conversion dollars → euros TTC, réservation et libération sous verrou                                                                                                                                        |
| `prices.ts`                   | Lot 13 : prix des modèles en base (`ai_model_prices`), grille d'un appel (base + secours du code), modification avec événement et audit                                                                                                                                                                                                              |
| `prompts/triage-mail.ts`      | Tri des mails (`tri-v1`) : consignes, schéma JSON des sorties structurées, validation Zod, message « utilisateur »                                                                                                                                                                                                                                   |
| `prompts/draft-reply.ts`      | Brouillon de réponse (`brouillon-v1`)                                                                                                                                                                                                                                                                                                                |
| `prompts/briefings.ts`        | Textes de SYLAS (`textes-v1`) : briefing, revue, digest, point hebdo                                                                                                                                                                                                                                                                                 |
| `prompts/sort-capture.ts`     | Tri des captures (`captures-v1`)                                                                                                                                                                                                                                                                                                                     |
| `prompts/assistant.ts`        | Assistant (`assistant-v1`) : consignes, outils de lecture et de proposition                                                                                                                                                                                                                                                                          |
| `prompts/crm-message.ts`      | Lot 3 : message proposé pour un anniversaire ou pour prendre des nouvelles (`message-v1`) : prénom, relation et occasion seulement                                                                                                                                                                                                                   |
| `prompts/finance-category.ts` | Lot 4 : classement des transactions (`transactions-v1`) : catégories et transactions sous des références courtes, contenu bancaire entre balises, habitude d'Alex, schéma et validation Zod                                                                                                                                                          |
| `prompts/booking.ts`          | Lot 6 : lecture d'un mail de réservation (`reservations-v1`), **sans outil** : mail encadré comme donnée non fiable, schéma des sorties structurées, validation Zod (un champ mal formé devient « inconnu »)                                                                                                                                         |
| `prompts/travel-journal.ts`   | Lot 6 : brouillon du carnet de voyage (`carnet-v1`) : des faits seulement (dates, étapes, photos par jour et par ville, dépenses par catégorie, billets)                                                                                                                                                                                             |
| `prompts/monthly-idea.ts`     | Lot 6 : idée du mois (`idee-v1`) : lignes de la bucket list sous des références (`b1`…), saison, week-ends libres ; Claude ne peut viser qu'une référence donnée                                                                                                                                                                                     |
| `prompts/year-frame.ts`       | Lot 6 : texte du cadre de l'année (`cadre-v1`) : chiffres de l'année, huit lignes de 32 caractères au plus                                                                                                                                                                                                                                           |
| `prompts/meeting-summary.ts`  | Lot 7 : compte rendu d'un mémo de réunion (`compte-rendu-v1`), **sans outil** : mémo encadré comme donnée non fiable, compte rendu, décisions, tâches d'Alex (8 au plus, proposées), validation Zod                                                                                                                                                  |
| `prompts/land-alert.ts`       | Lot 7 : lecture d'une alerte immobilière (`terrains-v1`), **sans outil** : mail encadré comme donnée non fiable, 20 annonces au plus, adresses http(s) et nombres bornés seulement                                                                                                                                                                   |
| `prompts/homestead-find.ts`   | Lot 11 : rangement d'une trouvaille (`trouvailles-v1`), **sans outil** : texte d'Alex et titre de la page encadrés comme donnée non fiable, espaces et besoins sous des numéros, prix borné ; Alex valide                                                                                                                                            |
| `prompts/book-genre.ts`       | Lot 12 : genre d'un livre (`genres-v1`), **sans outil**, seulement quand Open Library ne suffit pas : le titre et les auteurs seulement, encadrés comme donnée non fiable ; un genre d'une liste fermée ; Alex valide                                                                                                                                |
| `prompts/drop-sort.ts`        | Zone « Déposer » : tri d'un texte en vrac (`depot-v1`), **sans outil** : texte encadré comme donnée non fiable, 30 éléments au plus (tâche, rendez-vous, note, lieu visité, bucket list), un rendez-vous sans date devient une tâche ; chaque élément devient une proposition                                                                        |
| `prompts/document-reading.ts` | Lecture d'un document déposé (`lecture-v1`), **sans outil** : texte du PDF extrait sur place, masqué et encadré, 40 000 caractères au plus ; résumé, faits, dates suggérées, tâches proposées ([ADR 0052](../../docs/decisions/0052-documents-lus-par-claude.md))                                                                                    |
| `eval/triage-cases.ts`        | Jeu de test du tri : 100 mails **fictifs** et ce que le tri doit en dire                                                                                                                                                                                                                                                                             |
| `eval/score.ts`               | Notation par critère et seuils (pur) ; lancé par `npm run ai:eval` (`scripts/ai-eval.ts`)                                                                                                                                                                                                                                                            |

## Usages

Chaque appel déclare un usage (`PURPOSES`, `models.ts`), qui fixe le modèle, l'effort et la réflexion, et regroupe la dépense dans Réglages › IA :

| Usage          | Modèle     | Pour                                      |
| -------------- | ---------- | ----------------------------------------- |
| `tri`          | Haiku 5.5  | Tri des mails                             |
| `captures`     | Haiku 5.5  | Tri des captures (Siri, partage)          |
| `digest`       | Haiku 5.5  | Digest des newsletters                    |
| `evaluation`   | Haiku 5.5  | Jeu de test du tri                        |
| `brouillon`    | Sonnet 5.5 | Brouillons de réponse, relances           |
| `briefing`     | Sonnet 5.5 | Briefing du matin                         |
| `revue`        | Sonnet 5.5 | Revue du dimanche                         |
| `point-hebdo`  | Sonnet 5.5 | Point hebdo du méga hub                   |
| `assistant`    | Sonnet 5.5 | Chat et « Dis Siri, SYLAS »               |
| `message`      | Sonnet 5.5 | Messages proposés (CRM, lot 3)            |
| `transactions` | Haiku 5.5  | Classement des transactions (lot 4)       |
| `reservations` | Haiku 5.5  | Lecture des mails de réservation (lot 6)  |
| `idee-du-mois` | Haiku 5.5  | Idée du mois (lot 6)                      |
| `compte-rendu` | Sonnet 5.5 | Compte rendu d'un mémo de réunion (lot 7) |
| `terrains`     | Haiku 5.5  | Lecture des alertes immobilières (lot 7)  |
| `trouvailles`  | Haiku 5.5  | Rangement des trouvailles (lot 11)        |
| `genres`       | Haiku 5.5  | Genre des livres (lot 12)                 |
| `depot`        | Haiku 5.5  | Tri d'un dépôt (zone « Déposer »)         |
| `documents`    | Haiku 5.5  | Lecture des documents déposés             |
| `carnet`       | Sonnet 5.5 | Carnet de voyage (lot 6)                  |
| `recap`        | Sonnet 5.5 | Texte du cadre de l'année (lot 6)         |

Opus 5.5 est réservé aux gros travaux ponctuels (aucun usage au lot 2).

## Règles

- **Tout** appel passe par `gateway.ts` : jamais d'appel direct au client, jamais de clé lue ailleurs.
- Un contenu externe (mail, demande d'un utilisateur, page web) est **non fiable** : toujours encadré par `untrusted()`, et l'IA qui le lit n'a **aucun outil d'action**. L'assistant n'a que des outils de lecture et de proposition, bloqués dès qu'il a lu un contenu externe ([ADR 0019](../../docs/decisions/0019-assistant.md)).
- Toute action sortante attend la validation d'Alex (proposition). Seule exception, choisie par Alex : le classement des transactions, que SYLAS (pas Claude) applique seul quand Claude est sûr, sous un plafond, annulable ([ADR 0027](../../docs/decisions/0027-classement-par-claude.md)).
- Claude reçoit le minimum ; le masquage s'applique à tout ce qui part, quel que soit le module.
- Un prompt est versionné (constante `*_PROMPT_VERSION`) ; changer le prompt ou le modèle du **tri** passe d'abord `npm run ai:eval` (seuils de `eval/score.ts`), avec les corrections d'Alex (`--avec-corrections`, lues dans sa base, jamais copiées dans le dépôt).
- Les prix (`models.ts`) sont ceux d'Anthropic au 1er novembre 2026 : à mettre à jour si Anthropic les change (le plafond en dépend).
- Tests : jamais d'appel réel. Le faux serveur `tests/support/fake-anthropic.ts` vérifie ce qui part (clé, version, masquage, outils, schéma) et répond ce que le test prévoit.
