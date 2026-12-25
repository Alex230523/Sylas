# 2026-12-25 — H — Communication V7, étape 16C : organiser Mon réseau

C10 ([recette V7](../communication/RECETTE.md)).

## Ce qui change pour Alex

Contacts › Réseau a trois modes :

- **Explorer** : comme avant.
- **Organiser** : glisser une bulle, ou la déplacer aux flèches. Seule sa place à l'écran change. « Figer la disposition » et
  « Tout remettre en place » valent pour toute la carte.
- **Modifier la proximité** : glisser vers une autre couronne, qui s'allume. Rien n'est enregistré avant « Confirmer ». Une
  personne absente de la carte se place par son nom.

Trois questions au plus peuvent apparaître au-dessus de la carte (« Tu échanges souvent avec… Est-ce aussi une personne
proche ? »). Une question répondue ne revient pas.

## Choix

- Deux modes séparés : une bulle rangée ailleurs ne doit jamais changer une relation par accident.
- Une bulle déplacée ou figée porte un petit carré : sa distance ne dit plus sa proximité.
- Changer la couronne rend la bulle à sa place calculée, sauf si « Garder exactement cette place » est coché.
- « Garder… même si vous n'échangez plus » n'est demandé que si des échanges ont existé : sans trace, SYLAS ne sait pas.
- Aucun lien, aucune étiquette, aucune autorisation ne change. Une IA ne peut ni déplacer, ni répondre.

## Corrigé au passage

- La fenêtre d'une bulle placée bas sortait de la carte.
- Un choix de couronne commencé pour une personne restait affiché pour la suivante.

## Technique

- Migration additive `202612251835_reseau_disposition.sql`. Actions `crm.network.arrange` et `crm.network.answer`.

## Ce qui reste

- Groupes personnalisés libres. Seuils des questions à ajuster sur le vrai carnet.
