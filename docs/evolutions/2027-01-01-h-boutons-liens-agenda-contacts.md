# 01/01/2027 (h) — Boutons-liens : Agenda et fiche d'un contact

Suite de #387 et #394 (des boutons à la place des liens texte).

## Fait

- **Agenda** : « Tout afficher » (les calendriers masqués) est un bouton. `LinkButton` accepte `scroll={false}` : la page ne remonte pas en haut après le clic, comme avant.
- **Fiche d'un contact** : « Retour à l'annuaire » est un bouton avec le chevron de retour.
- **Messages enregistrés** : le retour vers Messages est un bouton.
- Plafonds de `tests/unit/liens-boutons.test.ts` : 32 liens `lnk`, 13 libellés à flèche (départ : 110 et 96).

## Chevrons sur les boutons qui avaient une flèche (accord d'Alex : « Chevron »)

- **Agenda** : « Précédent / Suivant » (jour, semaine, mois) et **Plan de sport** : « Semaine précédente / Semaine suivante » gardent leur bouton ; la flèche écrite dans le texte devient le chevron du bouton.
- **Espace des proches** : les retours « Mes espaces » et « Vacances » sont des boutons avec le chevron de retour.
- Plafond des libellés à flèche : 3 (départ : 96).

## Pas touché, exprès

- Mails : « ← Liste » (bouton propre au téléphone, avec sa classe) ; Messages : « ← Conversations », « ← Résumé » (#399 ouverte sur ce fichier). Même remplacement à faire ensuite.
- Mode concentration : « Fiche de la tâche → » a son propre style, fait pour cet écran.

## Reste

- Messages (après #388 et #393), Homestead, Hall of Fame et Voyages (après #392).
- Ce qui reste dans les plafonds après cela : des noms dans une liste (dossiers de Documents, sources d'un appareil, lien Strava, numéro d'urgence), des `<summary>` qui déplient un bloc et deux boutons de la bibliothèque. Ce ne sont pas des liens seuls ; le test pourra alors les nommer un par un au lieu de les compter.
