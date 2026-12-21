# 0036 — Thème « clair et calme » à la place du cockpit HUD sombre

- **Date** : 2026-12-03
- **Statut** : Acceptée ; fond, menu et thème sombre remplacés par l'[ADR 0056](0056-theme-givre-et-rail.md)
- **Lot** : hors lot (évolution de l'interface, après le lot 09)
- **Remplace en partie** : [0012](0012-interface-hud.md) (la direction visuelle ; le reste de 0012 tient toujours)

## Contexte

Le cockpit HUD (fond presque noir, accent cyan électrique, étiquettes en capitales à chasse fixe, coins lumineux, quadrillage) ne plaît pas à Alex à l'usage : trop « futuriste » pour un outil ouvert plusieurs fois par jour. Quatre pistes lui ont été montrées le 3 décembre 2026 sur une même page d'accueil (canvas « SYLAS — pistes de style ») : A « clair et calme », B « éditorial », C « sombre doux », D « bento coloré ». Alex a choisi **A**.

## Décision

- **Fond gris très clair, cartes blanches arrondies, un seul accent bleu** (`#1D4ED8`), dans l'esprit des outils de bureau sobres. L'accent garde son rôle : ce qui est actif, sélectionné ou urgent.
- **Une seule police, Inter**, en casse normale partout (fini les capitales espacées). Les chiffres utilisent Inter en chiffres de largeur égale (`.mono`) ; JetBrains Mono ne sert plus qu'au code, aux jetons et aux codes à usage unique (`--font-code`).
- Plus de quadrillage, de coins lumineux, de halo ni de glyphe « ◢ » devant les titres ; des ombres très légères et des bordures fines.
- L'orbe de SYLAS reste, en disque bleu plus petit qui respire, sans halo.
- La navigation devient une barre de pastilles ; la page active est en bleu sur fond bleu pâle.
- **Tout passe toujours par les jetons** de `src/app/globals.css` : le changement de thème n'a touché aucun composant, seulement le CSS, les textes écrits en capitales et la couleur du fond de carte (MapLibre « light »).

## Conséquences

- Contrastes revérifiés (WCAG 2.2 AA, axe dans les tests de bout en bout) : texte `#111827` et secondaire `#5B6472` sur blanc ou `#F6F7F9`, accent `#1D4ED8` sur blanc (6,7:1), avertissement `#B45309`, danger `#B91C1C`, réussite `#047857`.
- Les textes d'interface sont écrits en casse normale ; un libellé ne se met plus en capitales par `toUpperCase()`.
- Le fichier `src/components/hud.tsx` garde son nom pour ne pas changer les imports ; il porte désormais les briques du thème clair.
- Un thème sombre reste possible plus tard en redéfinissant les jetons sous `[data-theme="dark"]`.

## Alternatives écartées

- B « éditorial » (journal, titres en serif) : très lisible, mais trop typé pour des écrans de saisie (finances, réglages).
- C « sombre doux » : garde le sombre sans le néon ; Alex préfère le clair.
- D « bento coloré » : vivant, mais les couleurs de fond par tuile entrent en concurrence avec les couleurs des contextes et des états.
