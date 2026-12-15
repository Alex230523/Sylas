# 0019 — L'assistant lit et propose ; Alex valide

- **Date** : 2026-12-02
- **Statut** : Acceptée ; complétée par [0050](0050-matrice-d-autonomie.md) le 2026-12-15 (certaines actions deviennent autonomes, par une politique du serveur)
- **Lot** : 02

## Contexte

L'assistant SYLAS doit répondre aux questions d'Alex sur sa vie (« qu'est-ce que j'ai demain ? », « quels mails attendent une réponse ? ») et accepter des demandes en langage naturel (« rappelle-moi de réserver le terrain », « bloque une heure jeudi pour le budget »), depuis le chat de SYLAS et par « Dis Siri, SYLAS » sur l'iPhone. Il écrit aussi des textes réguliers : briefing du matin, revue du dimanche, digest des newsletters, point hebdo du méga hub.

Le danger : un modèle qui lit un mail ou la demande d'un inconnu peut être manipulé par ce texte (injection de prompt). S'il a des outils d'action, le contenu externe pilote SYLAS.

## Décision

**L'assistant (Claude Sonnet) a des outils de LECTURE et des outils de PROPOSITION ; il n'a aucun outil qui agit. Une proposition n'existe qu'après validation d'Alex.**

- **Outils de lecture** (`src/ai/prompts/assistant.ts`, exécutés par `src/domains/assistant/tools.ts` avec les fonctions publiques des modules) : chercher, lister les tâches, agenda, mails à traiter, lire un mail, météo, méga hub, colis, dernier texte de SYLAS.
- **Outils de proposition** : proposer une tâche, un événement, la fermeture d'une tâche d'application, un créneau pour une tâche. Ils n'exécutent rien : ils enregistrent une proposition (`ai_proposals`) avec des paramètres vérifiés par Zod, et c'est **SYLAS** qui en écrit la phrase montrée à Alex (« Créer la tâche « … » pour le jeudi 14 mars (Tigerstorm) »), jamais Claude. « Valider » l'exécute avec l'auteur `owner` ; « Refuser » la ferme ; sans réponse, elle expire après 14 jours.
- **Contamination** : dès qu'un outil rend un contenu venu de l'extérieur (mail, demande d'utilisateur, colis, tâche d'application, texte qui en résume), la conversation est marquée ; ses outils de proposition **refusent** jusqu'à la fin de cette conversation (l'interface le dit). Le contenu externe est toujours rendu entre balises `<donnees_externes>`.
- **Bornes** : 8 étapes d'outils au plus par question, 40 messages d'historique, 20 questions par minute dans le chat, 10 par minute par Siri. La réflexion de Sonnet entre deux outils est renvoyée telle quelle à l'API (signature), jamais montrée ni gardée dans le texte affiché.
- **Siri** : `POST /api/assistant/siri` avec un jeton de portée « assistant » (Réglages › Raccourcis, [ADR 0015](0015-jetons-de-capture.md) élargi aux portées) ; une question dans les 10 minutes poursuit la même conversation. Le jeton ne peut que poser des questions et créer des propositions, validées ensuite dans SYLAS.
- **Textes de SYLAS** (briefing, revue, digest, point hebdo) : SYLAS rassemble lui-même les faits (module par module, un module coupé n'apparaît pas) et Claude ne fait que rédiger, **sans aucun outil**. Un texte par période (unique en base) ; une notification renvoie vers lui.

## Conséquences

- Un mail piégé peut au pire faire écrire une phrase fausse dans une réponse ; il ne peut ni créer une tâche, ni écrire dans l'agenda, ni fermer une tâche dans une application.
- Une conversation qui a lu un mail ne peut plus rien proposer : Alex ouvre une nouvelle conversation pour la demande suivante. C'est voulu, et visible.
- Chaque proposition, décision et exécution laisse une trace (événements `ai.proposal_*`, audit), sans contenu.
- Les mêmes propositions servent aux automatisations (« Tâche → créneau », « Semaine planifiée », relance d'un mail sans réponse) : un seul endroit pour valider, la carte « À valider » du cockpit.

## Alternatives écartées

- **Outils d'action directs avec confirmation dans le texte** (« Je crée la tâche ? ») : la confirmation passerait par le modèle, donc par un contenu potentiellement manipulé.
- **Deux modèles (un qui lit, un qui agit sur un résumé)** : plus complexe, et le résumé peut transporter l'injection ; la proposition validée par Alex est plus simple et plus sûre.
- **Pas d'outils du tout** (Claude ne reçoit qu'un contexte préparé) : réponses moins utiles et prompts énormes ; les outils de lecture ciblés restent bornés et journalisés.
- **Assistant qui agit seul pour les petites choses** (une tâche, un rappel) : contraire à la règle « l'IA propose, Alex valide » ; le clic coûte peu.
