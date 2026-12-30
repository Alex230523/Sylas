# 30 décembre 2026 (k) — Tests de bout en bout instables : deux causes trouvées

Demande d'Alex : « occupe-toi des échecs » (les tests qui tombent de temps en temps, sur `main` ou sur une branche sans rapport).

## Corrigé

1. **Fiche d'une séance de sport : « Note enregistrée. » disparaissait aussitôt.** Vrai défaut d'écran, pas seulement de test. Le formulaire de la note portait une clé liée au texte de la note : enregistrer changeait la clé, la page relue recréait le formulaire, et le message de confirmation s'effaçait une demi-seconde après être apparu. Le test le voyait presque toujours, pas toujours (échec sur `main` le 30/12). La clé est retirée (`src/components/sport/workout-sheet.tsx`) : le message reste, le texte saisi aussi.
2. **Messages, « archiver au bouton » : le test changeait de page sans attendre la réponse du serveur.** La navigation coupait parfois la requête, et la conversation n'était pas archivée (échec sur `main` le 29/12). Le test attend maintenant la réponse (`tests/e2e/v7-messages-alertes.spec.ts`). L'écran, lui, n'avait pas de défaut.

## Cherché, pas reproduit

`v7-mails-style` (signature), `mails-anciens`, `v7-mails-reponses`, `v7-messages-enregistres`, `v7-apparence` : chacun rejoué seul sous charge du processeur, sans échec. Ils ne sont tombés qu'une fois chacun, au milieu d'une suite complète ; les traces de ces passages ne sont plus lisibles d'ici. Rien n'est changé pour eux.

## Limite connue, non traitée

La suite dure 45 minutes et plusieurs fichiers calculent « aujourd'hui » une fois au départ : un passage qui traverse minuit (heure de Bruxelles) peut échouer sans défaut réel (`lot-14b` plan 27, vu à 23 h 59). Le corriger demande de revoir chaque fichier ; à relancer simplement, en attendant.

## Vérifié

- Avant correction : après la page relue, le message de la note n'est plus dans la fenêtre (mesuré deux fois sur deux). Après : il y est toujours, 2,5 s plus tard.
- Les deux tests concernés et tout le fichier `v7-messages-alertes` : réussis sur une construction neuve.
