# 2026-12-21 — D — Communication V7, étape 03 : thème et composants communs

Étape 03 du chantier [Communication V7](../communication/README.md) (M4, M9, C2, MSG4), décidée par
l'[ADR 0056](../decisions/0056-theme-givre-et-rail.md).

## Ce qui change pour Alex

- **Réglages › Apparence** : thème Système (par défaut), Clair ou Sombre ; fond Aurore, Brume, Uni ou une image à
  lui (JPEG, PNG ou WebP, 4 Mo, privée, supprimable) ; transparence de 0 à 40 % (14 % par défaut). Chaque choix
  s'essaie sur la page même ; rien n'est gardé avant « Appliquer » ; « Annuler » et « Réinitialiser ».
- **Sur ordinateur** : le contenu est posé dans un cadre givré sur le fond, et le menu devient un rail anthracite
  de 72 px (pictogrammes, infobulles, volet par section au clic). Le bouton en haut du rail le déplie à 216 px ; le
  choix est gardé. Le téléphone ne change pas.
- **Thème sombre** sur toute l'application ; « Système » suit le Mac ou l'iPhone sans recharger.
- **Avatars** dans Mails, Contacts et Messages ; étiquette de projet teintée de la couleur du projet ; onglets de
  Contacts par le composant commun.
- **Messages** : la liste des conversations se redimensionne (souris, doigt, flèches de 8 px, double-clic), et la
  largeur est gardée par format d'écran.

## Technique

- Migration `202612210926_apparence.sql` : `appearance_settings` (une ligne) et `appearance_wallpaper` (une image).
- `src/domains/appearance/` (réglage, opacités, image vérifiée sur ses octets), actions `appearance.*` (interdites
  aux agents), routes `/api/reglages/apparence`, `…/colonnes`, `…/fond`.
- `src/server/appearance.ts` pose le thème sur `<html>` depuis la mise en page racine : aucun éclair.
- `globals.css` : jetons sombres, 89 couleurs écrites en dur remplacées par des jetons, fonds, cadre, rail, verre,
  mouvement ; `hud.tsx` : `Avatar`, `Tag`, `TabLinks`, `Skeleton` ; `split-pane.tsx` : `SplitPane`.
- Tests : `appearance.test.ts` (6), `appearance.integration.ts` (8), `v7-apparence.spec.ts` (9, axe en clair et
  en sombre, captures à cinq largeurs). `socle.spec.ts` vérifie maintenant le volet du rail compact ; `lot-14b`
  déplie le menu pour ses vérifications puis le replie.
- **Trouvé en passant** : `messages.spec.ts` n'est rattaché à aucun projet Playwright, donc jamais lancé ; une fois
  lancé, il révèle qu'une relève sans description du fil le repasse en « conversation ». Corrigé à part (voir la
  pull request de correctif), pour garder celle-ci sur le thème.

## Ce qui reste

- Les trois colonnes des Mails (dossiers, liste, lecture) et leurs poignées, la grille MESSAGERIE 1 et les bulles :
  étape 05. Les fiches CONTACT 1–7 : étape 04. Les gestes iPhone : étape 09.
- Les jetons d'entrée (`.enter-thread`, `.enter-card`…) existent ; chaque écran les prend quand il est refait.
