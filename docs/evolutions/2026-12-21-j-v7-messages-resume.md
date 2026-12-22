# 2026-12-21 — J — Communication V7, étape 05D : « Derniers messages reçus » (MSG6)

Dernière partie de l'étape 05 du chantier [Communication V7](../communication/README.md) : le résumé qui s'affiche à
l'ouverture de Messages, dans la grande surface de droite, tant qu'aucune conversation n'est ouverte.

## Ce qui change pour Alex

- **En ouvrant Messages**, la colonne de droite montre « Derniers messages reçus » au lieu d'une conversation
  présélectionnée. Par défaut : ce qui est arrivé **depuis ta dernière consultation** ; au tout premier accès, les
  dernières 24 heures, et l'écran le dit. Onglets « 24 heures », « 7 jours », et « Revoir le résumé précédent ».
- **Une carte par conversation**, jamais une par message : titre, plateforme, projet ou « Sans projet », catégories,
  nombre de nouveaux messages, auteurs d'un groupe, deux derniers extraits (« Voir l'extrait » pour le reste), et un
  état — « En attente de ta réponse » ou « Répondu ensuite ». Ce qui attend une réponse passe en premier.
- En haut, les chiffres de la période : conversations, messages reçus, en attente de ta réponse. Les filtres Toutes,
  À répondre et Mentions ne changent que les cartes affichées.
- **Le résumé ne marque rien lu.** « Ouvrir le fil » ouvre la conversation (lue selon la règle habituelle) ;
  « ← Résumé » ramène au même résumé, avec le même filtre, les mêmes extraits ouverts et la même position.
  « Marquer les N messages résumés comme lus » s'arrête aux messages du résumé : un message arrivé pendant la lecture
  reste non lu, et un bandeau signale qu'il y a du nouveau (« Actualiser »).
- **Le repère « dernière consultation »** n'avance qu'une fois le résumé affiché et visible une seconde, jamais pendant
  qu'une conversation le cache ; il ne recule jamais. Un message livré en retard par le Mac compte à son heure
  d'arrivée ; un import d'historique (envoyé plus de 30 jours avant son arrivée) ne compte pas. « Rien de neuf » dit
  aussi quand la relève du Mac est en retard. Les conversations privées et exclues n'y entrent jamais.
- Le résumé est fait d'extraits, sans IA. Les vues filtrées (Non lus, plateformes, catégories…) gardent la liste
  avec sa présélection sans lecture, comme avant.

## Technique

- Migration `202612220107_messages_resume.sql` (additive) : `message_recap_views`, une ligne (repère, précédent).
- `src/domains/messages/recap.ts` : `buildRecap`, `filterRecap`, `markRecapSeen` (n'avance que), `markRecapRead`
  (jusqu'au dernier message du lot, fil par fil, par `setThreadRead`).
- Actions `messages.recap.seen` et `messages.recap.read` (interdites aux agents), événement `messages.recap_seen`
  (sans contenu) ; routes `/api/messages/resume/vu` et `/api/messages/resume/lu`.
- `src/components/messages/recap.tsx` ; `inbox.tsx` garde le résumé monté et figé pendant l'aller-retour.
- Tests : `messages-resume.integration.ts` (5), `v7-messages-resume.spec.ts` (4).

## Ce qui reste

- Résumé par IA (« Résumé IA » au choix, sur contenu non sensible) : pas dans ce lot ; le résumé reste fait d'extraits.
- Mentions : seules les mentions Slack sont reconnues ; une mention dans un groupe WhatsApp n'est pas encore détectée.
- Questions, décisions et échéances extraites du texte (« confirmation avant vendredi ») : non faites.
- Le repère est un seul pour SYLAS (Mac et iPhone partagent la même consultation, la plus avancée l'emporte).
