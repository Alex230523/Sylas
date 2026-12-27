# 0069 — Biens immobiliers : prêt, simulateur d'achat, patrimoine

- **Date** : 2026-12-27
- **Statut** : Acceptée (réponses d'Alex du 27 décembre 2026 : « simulateur d'achat » d'abord ; patrimoine net : « oui, valeur moins prêt »)
- **Lot** : hors lot, suite de l'[ADR 0068](0068-biens-immobiliers.md)

## Contexte

Alex prépare un achat. Avant de signer, il veut essayer des chiffres : prix, apport, taux, durée, loyer, et voir la mensualité et ce qui reste chaque mois. Une fois le bien acheté, le prêt doit compter dans ce que le bien rapporte et dans son patrimoine.

## Décision

- **Un prêt** (`property_loans`) garde quatre choses : le capital, le taux annuel, la durée en mois, la date de la première mensualité (vide : simulation, ou prêt pas commencé). La mensualité, les intérêts et le capital restant dû **se calculent à la lecture** (`property-loan.ts`), jamais stockés.
- **Mensualité constante, taux fixe.** Le taux annuel est ramené au mois par la racine douzième, comme sur les grilles des banques belges (une grille de Beobank du 31 juillet 2026 donne 0,397047 % par mois pour 4,87 % par an), pas par une division par douze.
- **C'est une estimation** : ni assurance solde restant dû, ni frais de dossier, ni taux variable. L'écran le dit ; l'offre de la banque fait foi.
- **Le simulateur calcule dans la page, sans rien écrire.** Un seul bouton enregistre : le prêt (capital, taux, durée) et, pour un bien à l'étude, le prix, les frais et le loyer attendu sur sa fiche. La liste compare alors les projets avec les mêmes chiffres.
- **L'année d'un bien avec son prêt** : mensualité, ce qui reste par mois (net de l'année moins douze mensualités, divisé par douze), apport (prix et frais moins le capital emprunté), rendement sur l'apport. Le « net » et le rendement de l'ADR 0068 restent avant prêt.
- **Patrimoine net** de la page Finances : avec au moins un bien possédé et en cours, le chiffre en tête devient comptes plus immobilier ; l'immobilier vaut la valeur estimée (sinon le prix d'achat) moins le capital restant dû, à la part d'Alex. Un projet, un ancien bien ou un bien loué ne comptent pas. La courbe des douze mois reste celle des comptes : SYLAS ne connaît pas la valeur passée d'un bien.
- **Un prêt ne se note que sur un bien dont Alex est propriétaire.** Une IA le prépare sur validation, comme un bail.

## Conséquences

- Si le prêt est aussi un compte d'Actual (solde négatif), il est compté deux fois dans le patrimoine : l'écran le rappelle ; à Alex de le garder d'un seul côté.
- Sans date de première mensualité, tout le capital est dû.
- Les frais d'achat ne sont pas calculés : ils dépendent de la région et du type d'achat ; Alex les note.

## Alternatives écartées

- **Taux mensuel = taux annuel / 12** : ce n'est pas le calcul des banques belges ; l'écart est d'environ 9 € par mois sur 250 000 € à 3,5 % sur 25 ans.
- **Stocker le tableau d'amortissement** : il se recalcule en quelques microsecondes et ne peut pas se périmer.
- **Mettre l'immobilier dans la courbe du patrimoine** : il faudrait inventer une valeur pour chaque mois passé.
