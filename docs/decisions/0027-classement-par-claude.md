# 0027 — Classement des transactions : Claude pose seul quand il est sûr, propose sinon

- **Date** : 2026-12-03
- **Statut** : Acceptée
- **Lot** : 04

## Contexte

Les règles d'Actual classent ce qui revient toujours pareil (un bénéficiaire, une catégorie). Le reste attend une catégorie : un commerce nouveau, un libellé de banque peu lisible, une rentrée inhabituelle. Le plan directeur veut qu'Alex valide en un quart d'heure par semaine, pas qu'il classe chaque ligne.

Choix d'Alex au démarrage du lot : **« Auto si Claude est sûr »** — les cas très sûrs sont classés seuls (et annulables), le reste attend son clic.

## Décision

- **Ce qui passe par Claude** : les transactions des 90 derniers jours sans catégorie après les règles d'Actual, hors virements entre comptes, soldes d'ouverture et comptes hors budget, que Claude n'a pas encore vues. Par budget, par paquets de 20, toutes les 5 minutes et après une lecture qui apporte des transactions (tâche de fond `finance-classify` du worker).
- **Ce que Claude reçoit** (Haiku, usage « Classement des transactions », sorties structurées) : les catégories du budget sous des références courtes (c1, c2…), et pour chaque transaction sa date, son montant, le nom du compte, le bénéficiaire, le libellé de la banque, la note, et l'**habitude** d'Alex pour ce bénéficiaire (la catégorie qu'il a le plus souvent choisie, dans Actual ou dans SYLAS ; jamais une catégorie posée seule par Claude, pour qu'il n'apprenne pas de lui-même). Jamais un numéro de compte ni un solde ; la passerelle masque en plus tout IBAN ou numéro de carte resté dans un libellé ([ADR 0017](0017-ia-claude.md)).
- **Contenu non fiable** : bénéficiaire, libellé et note viennent de la banque ou d'un tiers ; ils sont entre balises, et Claude n'a aucun outil. Le schéma n'accepte que les références données ; Zod valide la réponse.
- **SYLAS décide, pas Claude** :
  - **appliquer seul** quand la confiance atteint le seuil (**0,9**) **et** que le montant ne dépasse pas le plafond (**500 €**, valeur absolue, rentrées comprises) ; la catégorie part vers Actual comme un choix d'Alex ([ADR 0026](0026-finances-actual-budget.md)) ;
  - **proposer** sinon (confiance d'au moins 0,5) : Alex accepte ou écarte d'un clic ;
  - **ne rien proposer** sous 0,5, ou après trois appels ratés : la transaction reste « à classer ».
- **Annulable** : tout classement fait seul se voit dans la revue du mois et dans la vue « Classées seules par Claude », avec « Annuler » ; une catégorie annulée n'est plus jamais reproposée.
- **Réglages** (Réglages › Finances, notés à l'audit) : couper Claude, couper seulement « poser seul », le seuil (80 à 99 %), le plafond.
- Une transaction classée entre la question et la réponse (par Alex ou dans Actual) n'est jamais touchée : la réponse est relue sous verrou avant d'être appliquée.

## Conséquences

- La plupart des petites dépenses courantes se classent seules ; les grosses et les douteuses attendent toujours Alex.
- Le coût reste faible (Haiku, 20 transactions par appel) et visible dans Réglages › IA, sous le plafond mensuel.
- Sans clé Claude, ou plafond atteint, rien n'est marqué : le classement reprend quand l'IA revient.

## Alternatives écartées

- **Toujours proposer** : plus prudent, mais des dizaines de clics par semaine pour des courses au supermarché.
- **Toujours appliquer** : une erreur sur un gros montant fausse le budget sans que personne ne la voie.
- **Apprendre des règles dans SYLAS** : Actual crée déjà ses règles quand Alex classe ; deux moteurs de règles finiraient par se contredire.
- **Envoyer tout l'historique à Claude** : coûteux et inutile ; l'habitude par bénéficiaire suffit.
