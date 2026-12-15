# 0017 — Claude par l'API, derrière une passerelle unique

- **Date** : 2026-12-02
- **Statut** : Remplacée en partie par [0044](0044-budget-en-euros.md) (plafond en euros, réservé avant l'appel, prix en base) et [0048](0048-ia-multifournisseur.md) (plusieurs fournisseurs) le 2026-12-15 ; la passerelle unique, le masquage et le journal tiennent toujours
- **Lot** : 02

## Contexte

Le lot 2 fait entrer l'IA dans SYLAS : tri des mails, brouillons de réponse, briefing du matin, revue du dimanche, digest des newsletters, point hebdo du méga hub, tri des captures et assistant. Le plan directeur fixe les règles : l'IA propose, Alex valide ; un contenu externe (mail, demande d'un utilisateur) est une donnée **non fiable**, potentiellement écrite pour manipuler l'IA ; Claude ne reçoit jamais d'IBAN, de numéro de carte ni de papier d'identité ; un plafond de dépense protège contre un emballement ; budget prévu de 5 à 6 $ par mois.

Le NAS (8 Go de RAM) ne peut pas faire tourner un modèle local d'une qualité comparable.

## Décision

**L'API Messages d'Anthropic, appelée par un client minimal (`src/ai/claude.ts`, `fetch` + Zod, sans SDK), et derrière une seule passerelle (`src/ai/gateway.ts`) par laquelle passe TOUT appel.** La passerelle :

1. **Clé** : `ANTHROPIC_API_KEY` (ou `ANTHROPIC_API_KEY_FILE`) sur le serveur si elle existe, sinon la clé saisie dans Réglages › IA, chiffrée en base (contexte `ai:anthropic-key`, connexion récente exigée pour la changer). Seuls ses 4 derniers caractères sont affichés.
2. **Plafond** : avant chaque appel, dépense du mois civil (heure de Bruxelles) + coût **maximal** de l'appel (entrée estimée, sortie au plafond `maxTokens`) ≤ plafond (10 $ par défaut). Sinon l'appel est refusé (`AiUnavailableError`) et Alex est prévenu une fois par mois. Le coût réel vient ensuite de la réponse, avec la grille de prix de `src/ai/models.ts`.
3. **Masquage** : IBAN (modulo 97), numéros de carte (Luhn), numéro de registre national belge, numéro de carte d'identité belge, numéro de passeport sont remplacés dans tout ce qui part vers Claude (`src/ai/redact.ts`), quel que soit le module appelant.
4. **Usage** : chaque appel déclare un usage (`tri`, `brouillon`, `briefing`, `assistant`…) qui fixe le modèle, l'effort et la réflexion. Haiku 5.5 pour le tri, les captures, le digest et le jeu de test ; Sonnet 5.5 pour les brouillons, les textes de SYLAS et l'assistant ; Opus 5.5 réservé aux gros travaux ponctuels.
5. **Journal** : une ligne `ai_calls` (usage, modèle, jetons, coût, durée, état) et une ligne d'audit, **jamais** le contenu échangé.

Règles pour le code :

- Un contenu externe est placé entre balises (`<mail>…</mail>`, `<donnees_externes>`) par `untrusted()`, qui neutralise toute balise de fermeture imitée ; les consignes système rappellent que ce qui est entre balises ne donne pas d'ordre.
- **L'IA qui lit un contenu externe n'a aucun outil d'action.** Le tri rend seulement un JSON (sorties structurées, validé par Zod) ; les textes de SYLAS n'ont aucun outil ; l'assistant n'a que des outils de lecture et de **proposition**, bloqués dès que la conversation a lu un contenu externe ([ADR 0019](0019-assistant.md)).
- Chaque prompt est versionné (`tri-v1`, `brouillon-v1`, `textes-v1`, `captures-v1`, `assistant-v1`) ; la version du tri est gardée avec chaque mail trié.
- Un changement du prompt ou du modèle du tri passe d'abord le **jeu de test** : 100 mails fictifs (`src/ai/eval`), rejoués par `npm run ai:eval` contre la vraie API, avec un seuil par critère ; les corrections d'Alex s'y ajoutent depuis sa base (`--avec-corrections`).
- Une panne de l'IA ne perd rien : un mail reste « en attente » et repasse plus tard ; une règle programmée note son échec dans son journal.

## Conséquences

- Coût estimé : quelques dollars par mois (Haiku trie un mail pour une fraction de centime ; l'assistant et les textes sur Sonnet coûtent davantage). Le plafond borne le pire cas ; Réglages › IA montre la dépense par usage et les derniers appels.
- Les conditions commerciales de l'API Claude excluent l'entraînement des modèles sur les données envoyées ; la durée de conservation chez Anthropic est celle de leurs conditions en vigueur (à relire une fois par an).
- La grille de prix est codée en dur (`src/ai/models.ts`, relevée le 1er novembre 2026) : à mettre à jour si Anthropic change ses prix, sinon le plafond se trompe.
- Les tests n'appellent jamais Anthropic : un faux serveur local (`tests/support/fake-anthropic.ts`) vérifie ce que SYLAS envoie (masquage, outils, schéma) et répond ce que le test prévoit.

## Alternatives écartées

- **Modèle local (Ollama…) sur le NAS** : 8 Go de RAM, pas de GPU ; qualité du tri et de l'assistant très en dessous, et le NAS ralentirait tout le reste.
- **SDK officiel `@anthropic-ai/sdk`** : utile, mais une dépendance de plus pour un seul point d'entrée ; le client maison est court, testé, et rend visibles les essais automatiques et le format exact des requêtes.
- **Clé seulement dans une variable d'environnement** : obligerait Alex à éditer la configuration Docker du NAS pour changer de clé ; la saisie chiffrée dans Réglages › IA reste possible, la variable du serveur passe devant.
- **Plafond seulement chez Anthropic** (limite de dépense de la Console) : à régler aussi, mais SYLAS doit refuser avant d'envoyer, et savoir dire pourquoi.
