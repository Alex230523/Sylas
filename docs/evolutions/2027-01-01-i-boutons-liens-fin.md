# 01/01/2027 (i) — Boutons-liens : fin de la conversion

Suite et fin de #387, #394 et #398 (des boutons à la place des liens texte, demande d'Alex).

## Fait

- **Chevrons** : « Liste » (Mails, sur téléphone), « Conversations » et « Résumé » (Messages).
- **Hall of Fame** « Bucket list », **Homestead** (fiche de l'espace, étapes, budget, trouvailles dans le plan 3D), **Messages** « Vérifier la fiche », **Concentration** « Fiche de la tâche » : des boutons.
- **Blocs qui se déplient** (« Ajouter une étape », « Noter un accompagnant », « Ajouter une visite à la main », « Changer l'horaire », « Corriger le tri »…) : même petit bouton, comme ailleurs dans SYLAS.
- `ButtonIcon` (`src/components/hud.tsx`) : l'icône de `LinkButton`, pour un vrai `<button>`.
- Classes `.lnk-btn` et `.focus-link` retirées : plus utilisées.

## Pour que cela ne revienne pas

Le test `tests/unit/liens-boutons.test.ts` n'a plus de plafond : il nomme les 13 liens texte voulus, avec leur raison, et refuse toute flèche dans le libellé d'un lien ou d'un bouton. Départ : 110 liens texte, 96 libellés à flèche.

Limite : un lien seul écrit sans classe et sans flèche n'est pas vu ; c'est la règle d'`AGENTS.md` et la relecture qui comptent.
