# 2026-12-25 — C — La fenêtre rouge « recharge la page » après chaque mise à jour

## Ce qu'Alex voyait

Souvent, en bas à droite : une fenêtre rouge qui dit qu'un problème est arrivé et qu'il faut recharger la page.

## Ce que j'ai cherché, et trouvé

- **Toutes les pages, une par une** (87 pages, ordinateur puis téléphone, sur les données de démonstration, en
  redimensionnant, en faisant défiler et en basculant les vues) : aucune erreur, aucune fenêtre.
- **Réseau coupé, serveur qui répond une erreur, onglet qui revient au premier plan** (15 pages) : aucune fenêtre.
- **Code périmé** (15 pages) : une erreur à chaque fois. Après un déploiement, une page déjà ouverte demande au
  premier clic des morceaux de code de l'ancienne version, qui n'existent plus. SYLAS affichait alors la fenêtre
  rouge. Avec une trentaine de fusions le 24 décembre, cela arrivait à chaque mise à jour, sur chaque onglet et sur
  le téléphone.

Je n'ai pas vu l'écran d'Alex : c'est la seule cause que j'ai su reproduire, pas la preuve que c'est la seule.

## Ce qui change

- **Après une mise à jour, la page se recharge toute seule**, vers le lien qu'Alex venait de cliquer. Le clic
  « marche », sans fenêtre.
- **S'il est en train d'écrire** (un champ modifié), rien n'est rechargé : un avis calme, pas rouge, lui dit de
  finir puis de recharger. Sa saisie reste.
- **Jamais deux rechargements automatiques en moins d'une minute** : si le nouveau code manque lui aussi, SYLAS
  demande au lieu de tourner en rond.
- **Rouge seulement pour une vraie erreur.** Une coupure de réseau pendant une lecture en arrière-plan donne un
  avis orange (« la connexion a coupé un instant »). Deux messages du navigateur sans conséquence n'ouvrent plus
  rien : « ResizeObserver loop » (un graphique qui se remesure) et « Script error. » (une extension).
- **Trois boutons sans garde** : « Annuler » d'un changement de proximité dans le réseau des contacts, « Supprimer
  le brouillon » et « Garder ma version » d'un mail. Un refus du serveur s'y affichait en fenêtre rouge ; il
  s'affiche maintenant à sa place.

## Technique

- `src/components/shell/error-kind.ts` (pur) : `errorKind`, `shouldAutoReload`.
- `src/components/shell/error-alerts.tsx` : rechargement automatique, lien cliqué retenu 4 secondes, trois tons.
- `src/app/globals.css` : le fond rouge de `.error-toast` ne vaut plus que pour `data-kind="critical"`.
- Aucune migration, aucune dépendance.

## Tests

- Unitaires : `tests/unit/error-kind.test.ts`.
- Bout en bout : `tests/e2e/mise-a-jour-code.spec.ts` (projet `mise-a-jour-code`) : un morceau de code vraiment
  manquant au clic d'un lien, rechargement unique, saisie gardée, avis sans conséquence, coupure de réseau.

## Reste

- Éviter l'erreur à la source : garder les fichiers statiques de la version précédente au déploiement
  (`mettre-a-jour.sh`), pour qu'une page ouverte finisse sa navigation sans recharger. C'est un changement du
  déploiement : à décider avec Alex.
- Si une fenêtre rouge revient, le texte entre parenthèses dit la cause : le noter.
