# 2026-12-26 — B — Étoiles, étapes et retraits : réponse au clic

Suite de l'audit de vitesse (25/12 G, 26/12 A). Rien ne change à l'écran, sauf que le bouton répond au clic.

## Ce qui change

- **Fenêtre et page d'un projet** (`ProjectSettingsControls`) : l'étoile « Favori » et le statut changent au clic ;
  un refus du serveur les remet.
- **Retirer une ligne d'un projet** (`RemoveButton` : journée, sponsor, versement, tranche) : une fois la question
  confirmée, la ligne part ; elle revient si le serveur refuse (`useLeavingRow`).
- **Fiche d'un contact** (`FavoriteButton`) : l'étoile répond au clic.
- **Étapes d'une séance de concentration** (`FocusSteps`) : la case répond au clic, les étapes se cochent à la suite.
- `useInstantValue(valeur, busy)` (`use-instant.ts`) : pour une valeur seule, la valeur choisie s'affiche tant que
  l'action est en cours (écriture et page relue), puis celle du serveur fait foi. Rien à défaire à la main.

## Pas changé, exprès

Les formulaires d'argent d'un projet (défraiements, versements, plafonds, financements, rapprochements) attendent
la réponse : afficher un montant ou un total que le serveur n'a pas encore validé serait faux. Les interrupteurs de
la page Maison aussi : ils commandent de vrais appareils. Les messages : une autre session y travaille.

## Tests

Bout en bout (`cases-immediates`) : étoile d'un contact allumée alors que l'écriture est retenue, puis refus (409)
qui la remet avec le message ; étoile d'un projet, quel que soit son état de départ. `lot-14b` couvre l'étoile et
le statut dans la fenêtre.
