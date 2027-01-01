# 01/01/2027 (b) — La fenêtre de recherche s'ouvre dans la page, plus dans le menu

Signalé par Alex : « la barre de recherche, pour parler à SYLAS, en haut à gauche dans le menu, ne marche pas ».

## Ce qui a été trouvé

- La fenêtre de recherche (⌘K, « Demande à SYLAS… ») était dessinée **à l'intérieur du menu**. Or le menu défile, a des coins arrondis et, sur téléphone, un flou. Une fenêtre « fixe » dessinée dans un tel bloc dépend du navigateur : elle peut y rester enfermée (invisible ou coupée à la largeur du menu).
- Mesuré dans Chromium, sur téléphone : la fenêtre tenait dans le menu (un pixel de moins que l'écran). Sur ordinateur dans Chromium, elle couvrait bien l'écran.
- **Pas reproduit tel qu'Alex le voit** : son SYLAS tourne dans Safari, qui n'est pas disponible dans l'environnement de test. La cause est donc probable, pas prouvée.

## Fait

- La fenêtre est maintenant posée directement dans la page (`createPortal` vers `document.body`, `src/components/shell/command-palette.tsx`). Plus rien du menu ne peut la découper ni la décaler. Comportement inchangé : ⌘K, clic, flèches, Entrée, Échap, retour du focus au bouton.

## Testé

- Bout en bout `socle` : la fenêtre couvre toute la fenêtre du navigateur à 1 440 px et à 390 px, elle est posée dans la page, le champ a le focus, Échap la ferme. Les autres parcours de la palette (`socle`, `v7-recherche`, `lot-11`) passent.
- Non fait : essai dans Safari. À confirmer par Alex après déploiement.

## Vu au passage, pas corrigé

- Sur la page d'accueil, à l'une des deux tailles essayées, un tableau qui défile (`.table-wrap`) n'est pas atteignable au clavier (règle d'accessibilité « scrollable-region-focusable »). Sans rapport avec la palette ; à reprendre à part.
