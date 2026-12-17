# 0050 — Matrice d'autonomie de l'IA, appliquée par le serveur

- **Date** : 2026-12-15
- **Statut** : Acceptée (mise en œuvre au lot 17)
- **Lot** : 13 (décision), 17 (mise en œuvre)
- **Complète** : [0019](0019-assistant.md) (tout passait par une proposition)

## Contexte

Le Masterplan (§15) veut trois niveaux — autonome, sur validation, interdit — appliqués côté serveur, jamais par les seules consignes données au modèle.

## Décision

- Une politique (agent, action) → autonome, validation ou interdit, lue par la couche d'actions. Ce qui n'est pas listé est refusé ou soumis à validation.
- Autonome : lire selon les droits, créer et modifier les tâches, préparer des réponses, modifier les documents autorisés, chercher des opportunités, préparer des candidatures, classer les transactions, proposer des décisions financières.
- Sur validation : réorganiser l'agenda, envoyer un mail, prendre un rendez-vous, contacter quelqu'un, envoyer une candidature, acheter, payer, créer une automatisation, changer un réglage.
- Une validation porte sur une action et des paramètres précis ; un changement de fond demande une nouvelle validation. Une consigne trouvée dans un mail, un document ou une page n'autorise jamais rien.

## Conséquences

- Les propositions actuelles (`ai_proposals`) deviennent le chemin « sur validation » ; historique, justificatif et annulation pour les actions réversibles.

## Mise en œuvre (lot 17, 17/12/2026)

- La politique de chaque action est dans son `defineAction` ; Alex peut la changer agent par agent (`agent_policies`), sauf « interdit », qui ne s'ouvre jamais.
- `runAction` relit à chaque demande ce qu'Alex accorde à l'agent : arrêt général, révocation, date de fin, modules, écarts.
- « Sur validation » : une proposition `agent_action` ; la valider exécute l'action avec ces paramètres, la matrice relue à ce moment.
- L'assistant de SYLAS (partie 3) suit la même matrice, comme agent `assistant`. Pour créer une tâche ou un événement, il passe toujours par une proposition : c'est plus strict que la matrice, ce qui est permis.

## Alternatives écartées

- **Des consignes dans le prompt** : contournables par injection.
