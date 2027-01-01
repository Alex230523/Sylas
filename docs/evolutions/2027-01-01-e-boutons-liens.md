# 01/01/2027 (e) — Des boutons à la place des liens texte : socle et Contacts

Demande d'Alex : il n'aime pas les mots bleus (avec ou sans flèche) qui servent de boutons ; il veut des boutons uniformes partout, sans changer les boutons existants ni retirer de fonctionnalité, et que cela ne revienne pas dans les prochains lots. Maquette validée : canvas « SYLAS — des boutons à la place des liens à flèche ».

## Fait

- **Un composant** : `LinkButton` et `LinkButtons` (`src/components/hud.tsx`). Il rend le petit bouton qui existait déjà (`.btn.small`) : pastille de ce qu'il y a à traiter, page en cours, icône de sens ou de réglage.
- **Contacts** converti : les six raccourcis de l'en-tête (ce qu'il y a à traiter d'abord, le réglage au bout), « Réinitialiser les filtres », le retour des fiches proposées et de la création, « Voir plus », « Messages de ce contact », « Chercher des doublons », « Toute la file », « Qui connaît qui », « Compétences ». Toutes les destinations sont gardées.
- **Pour que cela ne revienne pas** : règle écrite dans `AGENTS.md` (lue par tous les agents), dans `docs/DESIGN.md` et `src/components/README.md` ; test `tests/unit/liens-boutons.test.ts` avec deux plafonds qui ne font que baisser.

| Mesure                           | Avant | Après Contacts | Après le lot 2 |
| -------------------------------- | ----- | -------------- | -------------- |
| liens de classe `lnk`            | 110   | 101            | 68             |
| libellés de lien avec une flèche | 96    | 82             | 49             |

## Lot 2, même jour (même branche : il dépend du composant)

- **Réglages** (Système, Journaux, Mails, Messages, IA, Budget, Hub), **Documents** (accueil, fiche, couverture, lecture), **Finances** (accueil, transactions, revue du mois) et **Aujourd'hui** (carte « À traiter », « n autres ») convertis. Les pages d'avant et d'après (« Plus ancien », « Suivants », mois précédent et suivant) portent un chevron.
- `LinkButton` sait ouvrir un autre site dans un nouvel onglet (`external` : Actual, Paperless), garder une ancre (`id`) et un nom lu (`label`).
- Restés des liens texte, exprès : les liens au milieu d'une phrase (Réglages › Messages, « Régler ou faire le ménage » d'Aujourd'hui) et l'arbre des dossiers de Documents (ce sont des noms dans une liste).
- Pas touchés : les `<summary className="lnk">` (« Ajouter une étape »…), qui déplient un bloc et ne sont pas des liens : à traiter avec les fenêtres d'ajout ; Voyages n'avait que cela.

## Limite du garde-fou

Le test voit la classe `lnk` et les flèches. Il ne voit pas un lien seul écrit sans classe et sans flèche : pour celui-là, c'est la règle écrite et la relecture qui comptent.

## Reste à faire

- Santé (accueil, Mesures, Dossier, Appareils) : **après la fusion de #382**, qui modifie les mêmes pages (boutons « + Ajouter » et fenêtres, autre session).
- Agenda et Tâches après #385 ; Messages et Mails après #383 et #388 ; Inventaire et Sport après #380.
- Puis Homestead, Hall of Fame, Hub, le reste. À chaque lot, baisser les plafonds.
