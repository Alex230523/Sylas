# 0056 — Thème givré, mode sombre et rail compact

- **Date** : 2026-12-21
- **Statut** : Acceptée
- **Lot** : Communication V7, étape 03 (M4, M9, C2, MSG4)

## Contexte

La V7 (« Mails, Contacts, Messagerie et Agenda ») demande une apparence proche de la maquette MAIL 1 : un fond
abstrait derrière un cadre givré, un rail anthracite étroit, des panneaux translucides, un mode sombre et un
réglage d'apparence. L'[ADR 0036](0036-theme-clair-et-calme.md) avait choisi des cartes blanches posées sur un
gris plat, sans thème sombre ni transparence, et un menu latéral blanc de 248 px.

## Décision

- **Jetons redéfinis, pas de seconde feuille.** Le thème sombre redéfinit les variables de `:root` sous
  `[data-theme="dark"]`, et sous `@media (prefers-color-scheme: dark)` pour `[data-theme="system"]` : « Système »
  suit l'appareil sans script ni rechargement. Les couleurs écrites en dur dans les règles (89) sont devenues
  des jetons sémantiques (`--ok-*`, `--amber-*`, `--violet-*`, `--pink-*`, `--sky-*`, `--danger-ink`, `--orange`).
- **Rien côté client pour la première image.** La mise en page racine pose `data-theme`, `data-wallpaper`,
  `data-rail`, `data-glass` et les opacités du verre sur `<html>` à partir du réglage enregistré
  (`src/server/appearance.ts`) : aucun éclair du mauvais thème. Les proches et les pages d'accès gardent
  l'apparence par défaut, sans l'image importée.
- **Un seul réglage, celui d'Alex** (`appearance_settings`, une ligne) ; l'image importée vit dans
  `appearance_wallpaper` (JPEG, PNG ou WebP reconnus sur leurs octets, 4 Mo au plus), servie par SYLAS seul, au
  propriétaire seul, avec `nosniff` et une politique `sandbox`. Les actions `appearance.*` sont interdites aux
  agents.
- **Verre mesuré.** Dossiers au taux choisi (14 % par défaut, 0 à 40 %), liste à 70 % du taux, lecteur à 2 % au
  plus, papier d'un mail toujours opaque. Le cadre qui porte les titres ne prend que la moitié du taux : à
  40 %, le texte secondaire garde 4,5:1. Surfaces opaques à 0 %, si l'appareil demande moins de transparence,
  ou si le flou n'existe pas.
- **Rail compact par défaut** (72 px, pictogrammes), déplié à 216 px au choix, mémorisé. En compact, une section
  s'ouvre en volet au clic ou au clavier, jamais au survol ; les libellés restent lus par les lecteurs d'écran et
  s'affichent en infobulle. Le téléphone garde sa barre du haut et son menu complet.
- **Mouvement par jetons** (survol 120 ms, nouveau fil 150 ms, menu 130 ms, fiche 230 ms, éditeur 180 ms,
  suggestion 160 ms, une seule courbe), sans transition universelle ; tout tombe à 0 avec
  `prefers-reduced-motion`.

## Conséquences

- L'ADR 0036 reste valable pour l'esprit (un accent, Inter, sobriété) ; ce qui concerne le fond, le menu et
  l'absence de thème sombre est remplacé ici.
- Un nouvel écran n'écrit plus de couleur dans une règle : il prend un jeton, sinon il sera faux en sombre.
- Les tests de bout en bout qui supposaient le menu déplié le déplient eux-mêmes (`lot-14b`), ou vérifient le
  volet (`socle`) ; `v7-apparence.spec.ts` vérifie le compact, le sombre et la poignée des colonnes.
- Le flou est porté par une couche `::before` derrière le contenu, jamais par le cadre ou le panneau : posé sur un
  parent, il déplacerait les éléments « fixes » qu'il contient (trouvé par le parcours de l'agenda, plan 13).
- La mise en page racine lit la session et une ligne de base à chaque page (mise en cache le temps du rendu).

## Alternatives écartées

- **Thème posé par un script en tête de page** (lecture de `localStorage`) : un éclair possible, et un réglage
  qui ne suit pas Alex d'un appareil à l'autre.
- **Fond photographique fourni** : une image lourde à servir et une licence à vérifier ; les fonds intégrés sont
  des dégradés CSS originaux, sans texte ni fichier.
- **Garder le menu blanc de 248 px** : il mange la place de la troisième colonne des Mails (étape 05).
