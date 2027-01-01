# Des boutons à la place des formulaires : composant commun et Santé

- **Date** : 1er janvier 2027
- **Branche** : `claude/sante-boutons-pop-ups`, partie de `main` à `038c4de6`
- **Demande d'Alex** (30/12, maquette validée le 01/01, variante B) : « plein d'endroits où c'est pour rentrer des données […] j'aimerais que tous ces endroits-là deviennent des boutons […] quand je clique sur le bouton, il y a un pop-up ». Règle ajoutée le 01/01 : **ne jamais supprimer de fonctionnalité**.

## Ce qui change

- Un bouton **« + Ajouter »** en haut de chaque page de Santé. Il ouvre un menu (une ligne par chose à ajouter) ; chaque ligne ouvre le formulaire dans une petite fenêtre. Une page qui n'a qu'une chose à ajouter a un bouton direct (« + Noter un appareil »).
- **Modifier une ligne** : un bouton sur la ligne ouvre la même fenêtre, déjà remplie (avant : un formulaire déplié sous la ligne).
- La fenêtre se ferme seule quand l'enregistrement a réussi ; la confirmation (« Traitement ajouté. ») s'affiche à côté du bouton. En cas d'erreur, elle reste ouverte avec ce qui est saisi.
- Les formulaires sont les mêmes, avec les mêmes champs et les mêmes actions : rien n'est retiré.

| Page            | Dans « + Ajouter »                                                                                                                | Boutons de ligne                                                                   |
| --------------- | --------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| Santé           | mesure, rendez-vous, vaccin, complément ou médicament, prise de sang, soignant, problème de santé, import d'un fichier de mesures | « Modifier la fiche », « Modifier » un vaccin                                      |
| Dossier médical | complément ou médicament, rendez-vous, soignant, prise de sang, problème de santé                                                 | « Modifier, stock, arrêter », « Noter » une consultation, « Modifier » un problème |
| Mesures         | mesure, import d'un fichier                                                                                                       | « Régler » (nuits et chambre), « Choisir les tuiles »                              |
| Appareils       | « + Noter un appareil »                                                                                                           | « Modifier » une fiche                                                             |
| Génome          | fichier brut, marqueur à suivre                                                                                                   | —                                                                                  |

Non touché : les contacts d'urgence (la liste est aussi l'éditeur : ordre d'appel, numéros à appeler, propositions ; ses ajouts étaient déjà repliés), les cases des habitudes et des prises.

## Comment c'est fait

- `src/components/add-menu.tsx` : `AddMenu` (bouton, menu au clavier, fenêtres) et `DialogButton` (bouton d'une ligne), sur le `Dialog` existant (`wide` pour un formulaire à colonnes).
- `src/components/use-action.tsx` : contexte `ActionDone`. Une fenêtre le fournit ; `run` l'appelle quand l'action a réussi. Absent ailleurs : aucun autre écran ne change.
- Aucune migration, aucune route, aucune action nouvelle.

## Tests

- Bout en bout : `tests/e2e/lot-03.spec.ts` et `tests/e2e/lot-05.spec.ts` passent par les fenêtres (`tests/e2e/fenetres.ts` : `openAdd`, `openFrom`, `closeWindow`), axe compris.

## Reste

Même principe à appliquer, page par page : Homestead, Hall of Fame, Voyages, Sport, Finances › Biens, Contacts, Objectifs, Tâches › Projets, Habitudes, Citations, Maison. L'Inventaire après sa refonte.
