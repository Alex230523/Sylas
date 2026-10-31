# `src/ai` — Claude dans SYLAS (lot 2)

Vide au lot 0. Contiendra :

- les **prompts versionnés** (un fichier par usage : tri des mails, briefing, revue du dimanche, catégorisation…), jamais modifiés sans passer le jeu de test ;
- les **outils** donnés à Claude dans le chat (fonctions de SYLAS), chacun avec son schéma Zod ;
- le **jeu de test du tri** : une centaine de mails déjà classés ; un changement de prompt ou de modèle doit faire au moins aussi bien avant d'être activé.

## Règles fixées dès maintenant (plan directeur, partie Sécurité › IA)

- Un contenu externe (mail, document, page web) est une donnée **non fiable** : l'IA qui le lit n'a **aucun outil d'action** (injection de prompt). Elle classe et propose, rien d'autre.
- Toute action sortante attend la validation d'Alex.
- Chaque appel à Claude et chaque action sont inscrits au journal d'audit (auteur `ai`).
- Claude reçoit le minimum : jamais d'IBAN, de numéro de carte ni de papier d'identité.
- Un plafond de dépense mensuel bloque la clé API en cas d'emballement.
- Modèles : Haiku pour le tri, Sonnet pour le briefing, l'assistant et les revues, Opus seulement pour les gros travaux ponctuels.
