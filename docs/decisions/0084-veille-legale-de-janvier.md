# 0084 — Veille légale : un contrôle chaque janvier, par une tâche planifiée de Claude

- **Date** : 2027-01-01
- **Statut** : Acceptée (réponses d'Alex du 1er janvier 2027 : « plafond de défraiement devra se baser sur un scan annuel des modifications légales », puis, au choix entre une tâche planifiée de Claude et une relève faite par SYLAS : « okok do it, et en général pour le futur et déjà maintenant pour tous les points qui sont légaux je veux un check tout le temps en janvier et me fais une notif : soit propose modif, soit me dis que c'est ok rien ne change »)

## Contexte

Le 1er janvier 2027, la fenêtre Tigerstorm ne comptait plus rien : les plafonds de défraiement gardés dans SYLAS étaient ceux de 2026, et la loi les indexe chaque 1er janvier. D'autres repères de SYLAS viennent de la loi (repères fiscaux de Prêt, règles d'indexation d'un loyer, garantie légale) et vieillissent de la même façon, sans que rien ne le signale.

## Décision

- **Un registre** des repères légaux de SYLAS : [docs/VEILLE-LEGALE.md](../VEILLE-LEGALE.md). Tout repère nouveau s'y ajoute dans la pull request qui l'apporte (règle écrite dans `AGENTS.md`).
- **Un contrôle les 5 et 25 janvier**, fait par une tâche planifiée de Claude, hors de SYLAS : elle relit les sources officielles, compare, et rend compte.
- **Un compte rendu à chaque passage**, même quand rien ne change : une tâche dans SYLAS et une notification de Claude. Chaque repère y est « à valider », « pas encore publié », « rien ne change » ou « non vérifié ».
- **Rien n'est modifié sans Alex** : un repère en base passe par une proposition « À valider » ; un repère écrit dans le code passe par une pull request.
- **SYLAS garde la trace et tend un filet** (question d'Alex : « est-ce que le contrôle est intégré à Sylas ? je pourrais débrancher claude et mettre chat à la place par exemple ? », puis « oui stp » à la proposition) : l'agent note chaque passage (action `tasks.legal_review.record`, table `legal_reviews` : une année et trois comptes, aucun montant) ; SYLAS en fait une notification, et la règle « Veille légale : contrôle de janvier manquant » prévient Alex fin janvier si aucun passage n'est noté. La consigne du contrôle est écrite dans le registre, pour n'importe quel agent.
- **Aucune valeur devinée** : un montant introuvable sur une source officielle n'est ni estimé ni calculé par règle de trois.

## Conséquences

- SYLAS ne fait aucune requête externe de plus et ne dépense rien : le budget de 10 € par mois n'est pas touché.
- Le contrôle dépend d'un agent et, pour écrire dans SYLAS, du Mac allumé. S'il n'a pas lieu, SYLAS le dit lui-même (deux rappels : à partir du 27 janvier et du 10 février).
- Noter un passage est ouvert aux agents sans validation : cela n'écrit aucun montant. L'action vit dans le module Tâches, parce que toute action du module des fenêtres de projet (l'argent) reste sur validation (ADR 0050).
- Le contenu lu sur le web est une donnée : la tâche n'exécute aucune instruction trouvée dans une page.

## Options écartées

- **Une automatisation de SYLAS qui lit la page officielle** : autonome, mais une requête externe de plus, et fragile dès que la page change de forme.
- **Indexer soi-même** (appliquer le coefficient de l'année) : le résultat peut différer du montant publié au centime près, et un plafond dépassé requalifie tous les défraiements de l'année.
