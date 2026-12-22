# 2026-12-22 — B — Communication V7, étape 07B (première partie) : l'éditeur enrichi (M11, 11.2)

Suite de l'étape 07 du chantier [Communication V7](../communication/README.md), après la fenêtre et le bouton
(07A). Cette partie livre l'éditeur de texte enrichi : 13 des 17 capacités de 11.2 en tout ou en partie. Images,
pièces jointes, réponses et transferts dans la fenêtre, et voie « texte seul » viennent dans la seconde partie de 07B.

## Ce qui change pour Alex

- **Une barre de mise en forme** en haut du message, toujours la même : style du bloc (Texte courant, Titre,
  Sous-titre, Liste à puces, Liste numérotée, Citation, Encadré), Gras, Italique, Souligné, Barré, Lien et « Plus
  d'outils ». Le bouton actif se voit (enfoncé). Rien ne flotte au-dessus du texte sélectionné.
- **« Plus d'outils »** (à la demande) : taille Petit / Normal / Grand, six couleurs lisibles et « Autre couleur »,
  « Style du paragraphe » (retire taille et couleur), alignement gauche / centre / droite, et Insérer : Tableau,
  Séparateur, Encadré, Citation. Sans texte sélectionné, taille et couleur s'appliquent à tout le bloc ; gras,
  italique… s'appliquent à ce qu'on tape ensuite.
- **Raccourcis** : Ctrl/⌘+B, I, U ; Ctrl/⌘+Z défait la dernière mise en forme ou manipulation (la frappe garde
  l'annulation du navigateur). « Annuler la dernière action » reste affiché.
- **Listes** : Entrée continue la liste ; Entrée sur un élément vide en sort (ou remonte d'un niveau) ; Tab et
  Maj+Tab indentent sur trois niveaux. Retour arrière au début d'un titre, d'une liste ou d'une citation retire
  d'abord le style, puis réunit avec le bloc du dessus.
- **Liens** : « Lien » ouvre un petit panneau avec deux champs, « Texte du lien » et « Adresse du lien » (https://,
  mailto: ou tel:). Le curseur dans un lien affiche « Modifier le lien » ; « Retirer le lien » garde le texte.
- **Commandes « / »** : « / » au tout début d'un bloc vide ouvre une liste filtrée en français (Bouton, Titre,
  Sous-titre, Listes, Citation, Encadré, Tableau, Séparateur, Texte courant) ; flèches, Entrée, Échap. Une adresse
  (`https://…`, `/dossier/fichier`) ou une date (`12/03`) ne l'ouvre jamais.
- **Tableau** simple : cases de texte, première ligne en en-tête (facultative), ajouter une ligne ou une colonne après
  la case courante, supprimer la ligne ou la colonne courante ; au-delà de quatre colonnes, un avertissement de
  débordement sur téléphone (repris avant l'envoi).
- **Séparateur** : un trait sobre, qu'on supprime au clavier (Retour arrière juste après, Suppr juste avant, ou Suppr
  quand il a le focus).
- **Encadré** : un titre facultatif, un cadre et un fond discret — lisible sans couleur. **Citation** : un passage
  cité, distinct du fil d'origine (qui viendra avec les réponses).
- **Déplacer un bloc** : la poignée à six points se glisse (trait d'insertion, défilement près des bords), se déplace
  aux flèches haut et bas, et un toucher ouvre Monter / Descendre / Dupliquer / Supprimer. Tout se défait.
- **Coller** : le texte collé d'une autre application garde gras, italique, souligné, barré, couleur, taille et liens ;
  tout le reste (scripts, événements, images, classes, balises inconnues) est écarté.
- L'aperçu (ordinateur, 390 px, 320 px, version texte) montre ces éléments tels qu'ils partiront.

## Technique

- `src/domains/mail/compose-doc.ts` passe en **version 2** : chaque bloc de texte porte des passages (« runs ») stylés ;
  nouveaux blocs titre, élément de liste, citation, encadré, séparateur, tableau. Un document de version 1 (07A) est
  lu et monté en version 2 sans perte (`composeDocSchema`), y compris les brouillons déjà en base. Pas de migration :
  la colonne `document` est un JSON versionné.
- Contrôles ajoutés : destination de lien (https, mailto, tel ; lien interne signalé), couleur de texte peu lisible,
  tableau trop large pour un téléphone.
- Rendus : HTML (balises `strong`, `em`, `u`, `s`, `a`, `h2`/`h3`, `ul`/`ol`, `blockquote`, `hr`, `table`, styles
  intégrés) et texte (« libellé (adresse) », « • » et « 1. » par niveau, « > », trait, tableau « a | b ») de la même
  révision.
- `src/domains/mail/compose-ops.ts` (pur) : Entrée, Retour arrière, Suppr, style de bloc, alignement, indentation,
  commandes « / », tableau.
- Écran : `rich-block.tsx` (bloc modifiable, jamais source de vérité : il est relu à chaque frappe),
  `rich-text.ts` (DOM ↔ passages, nettoyage du collage, positions de sélection), `format-bar.tsx` (barre et panneau
  de lien), `table-editor.tsx`, `block-editor.tsx` réécrit.
- Tests : `mail-compose-rich.test.ts` (16), `mail-compose-doc.test.ts` (11, dont la lecture d'un document 07A),
  `mails-redaction.integration.ts` (6 : un document enrichi part en multipart chez le faux Gmail ; un brouillon 07A
  se relit), `v7-mails-enrichi.spec.ts` (3), `v7-mails-redaction.spec.ts` (4, inchangé sur le fond).

## Limites observées

- Vérifié sur les connecteurs **simulés** seulement ; Gmail web, Apple Mail et Outlook réels restent à essayer sur un
  envoi à soi-même (listes imbriquées, encadré et tableau en particulier).
- La sélection ne s'étend pas sur plusieurs blocs : la mise en forme s'applique dans un bloc à la fois.
- L'analyse axe de l'aperçu ouvert se fait directement (sans attendre le « réseau au repos ») : Playwright ne voit pas
  le cadre isolé de l'aperçu se stabiliser dans ce scénario, alors qu'aucune requête ni mutation n'a lieu.

## Ce qui reste (étape 07)

- 07B, seconde partie : images (redimensionnement proportionnel, texte alternatif, limites du compte, aucun partage
  public), pièces jointes, réponses et transferts dans la fenêtre (avec la citation du fil protégée), compte proposé
  selon le projet et les destinataires, voie « texte seul » avec aperçu dégradé et choix explicite, autres contrôles
  avant envoi (pièce promise, prénom, jour / date, montant, réponse large), aperçu avec signature et pièces jointes.
- 07C : signatures selon le destinataire et le fil ; historique des versions.
- 07D : assistant de rédaction commun (M10) et réponses Messages (MSG9).
