# 0048 — IA multifournisseur et politique des données

- **Date** : 2026-12-15
- **Statut** : Acceptée (mise en œuvre au lot 18)
- **Lot** : 13 (décision), 18 (mise en œuvre)
- **Remplace en partie** : [0017](0017-ia-claude.md) (Claude comme seul fournisseur ; il reste le premier)

## Contexte

La passerelle parle le format de l'API Claude. Le Masterplan (§12) veut pouvoir changer de fournisseur, utiliser des modèles locaux, et choisir par tâche, confidentialité et budget.

## Décision

- La passerelle garde le plafond, le masquage et le journal, et appelle une interface « fournisseur » neutre ; le code Claude devient le premier adaptateur.
- Un second fournisseur s'ajoute après une évaluation sur les vrais cas de SYLAS (jeu de test du tri), pas par principe : Ollama sur le Mac ou le NAS pour les données privées, un fournisseur cloud de secours ensuite.
- Routage en configuration : usage → modèle préféré, modèle de secours, catégories de données permises par fournisseur.
- L'offre gratuite de Gemini, qui sert à améliorer les produits de Google, est exclue pour toute donnée personnelle.

## Conséquences

- Les prix sont déjà en base ([0044](0044-budget-en-euros.md)).
- Le masquage par expressions régulières n'est pas une anonymisation : la politique des données décide de ce qui part, pas le masquage.

## Mise en œuvre (lot 18, 17/12/2026)

- **Interface « fournisseur »** : la requête et la réponse gardent le format de l'API Messages (Claude, premier adaptateur) ; Ollama traduit dans les deux sens (`src/ai/ollama.ts`). Aucune dépendance ajoutée.
- **Politique des données** (`src/ai/policy.ts`) :
  - quatre catégories, publique, personnelle, de tiers et finances ; la santé n'en est pas une ;
  - chaque usage déclare les siennes, chaque fournisseur reçoit celles qu'Alex coche (table `ai_providers`) ;
  - un fournisseur qui entraîne sur les données ne reçoit que « publique ».
- **Routage** (table `ai_routes`) :
  - par usage, un modèle préféré et un secours ;
  - sans route, le modèle Claude de l'usage, comme avant ;
  - le secours ne sert qu'en cas de panne, jamais après un refus.
- **Évaluation avant adoption** : `npm run ai:eval -- --modele ollama:<nom>`.

## Alternatives écartées

- **Une bibliothèque d'abstraction tierce** : une dépendance de plus pour une interface de quelques fonctions.
