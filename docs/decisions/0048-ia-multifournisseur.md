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

## Alternatives écartées

- **Une bibliothèque d'abstraction tierce** : une dépendance de plus pour une interface de quelques fonctions.
