# 0057 — Style Givre : des cartes en verre, plus de grand cadre

- **Date** : 2026-12-23
- **Statut** : Acceptée (remplace en partie l'[ADR 0056](0056-theme-givre-et-rail.md))
- **Lot** : Givre, lot 1 (le socle)

## Contexte

Alex a trouvé l'apparence de SYLAS datée. Parmi quatre pistes dessinées sur la page Aujourd'hui (canevas
« SYLAS — Aujourd'hui, avant et après », page « Autres styles »), il a choisi la piste A, « Givre », puis validé
les maquettes de toutes les pages dans ce style : ordinateur, mode nuit et iPhone.

L'ADR 0056 posait un seul grand cadre givré autour du contenu, avec des cartes presque opaques (86 %) dedans, et
un rail anthracite le jour comme la nuit. La maquette validée fait l'inverse : pas de cadre, chaque carte est
un panneau de verre posé sur le fond, et le menu est en verre clair le jour.

## Décision

- **Chaque carte porte son verre.** `.panel` devient un panneau translucide (64 % au départ), flou de 28 px,
  liseré clair, coins de 28 px, ombre profonde et douce. Le verre est une couche `::before` derrière le contenu,
  comme pour le cadre de l'ADR 0056 : un flou posé sur la carte deviendrait le repère des éléments « fixes »
  qu'elle contient. Le grand cadre disparaît ; les titres de page sont posés à même le fond.
- **Le menu suit le thème.** En verre clair le jour, anthracite la nuit ; la page courante est une pastille
  pleine (sombre le jour, claire la nuit). Il reste repliable en pictogrammes, et il est déplié au départ.
- **Le fond s'affiche partout**, téléphone compris, puisque les cartes en verre se posent dessus. « Aurore »
  devient quatre lueurs douces (cyan, indigo, rose, or) ; la nuit, les mêmes en sourdine.
- **Un seul bleu plein pour agir.** `--accent-solid` garde le même bleu le jour et la nuit pour les boutons
  d'action ; `--accent` (liens, états actifs) continue de s'éclaircir en sombre pour rester lisible.
- **Une échelle, pas des valeurs.** Six tailles de texte (`--fs-meta` 12, `--fs-small` 13, `--fs-body` 15,
  `--fs-title` 17, `--fs-lead` 22, `--fs-page` 40), des rayons nommés (`--radius-small` 12, `--radius` 16,
  `--radius-tile` 22, `--radius-card` 28, `--radius-pill`), un espacement de 24 px. Les boutons sont des
  pastilles ; les onglets d'un module sont soulignés.
- **Plus Jakarta Sans** remplace Inter pour l'interface, servie par SYLAS comme les autres polices
  (`@fontsource-variable/plus-jakarta-sans`, aucune requête extérieure). Inter reste la police de repli.
  **Amendé le 27/12/2026** : à l'usage, Alex préfère l'ancienne police. Inter redevient la police de l'interface ;
  Plus Jakarta Sans n'est plus chargée ni installée. Le reste du style Givre ne change pas.
- **Transparence de 0 à 60 %**, 36 % au départ (le verre de la maquette). Une migration passe à 36 % la ligne
  restée à l'ancienne valeur de départ (14 %) ; tout autre choix d'Alex est gardé.
- **Un garde-fou** (`tests/unit/design-jetons.test.ts`) plafonne le nombre de couleurs écrites en dur, de tailles
  de texte et de rayons dans la feuille : il ne peut que baisser.

## Conséquences

- Ce lot change l'aspect de **toutes** les pages d'un coup, sans changer leur composition : les pages se
  recomposent ensuite une à une, chacune comparée à sa maquette (lots 2 à 6).
- Les surfaces qui ne sont pas des `.panel` (cartes personne, volets des mails, tuiles de chiffres) gardent leur
  fond opaque jusqu'à leur lot : elles ont déjà les nouveaux rayons, bords et polices.
- Le flou coûte du calcul sur un vieil appareil : transparence à 0, « réduire la transparence » du système ou un
  navigateur sans flou rendent des cartes opaques, sans flou.
- Le texte secondaire posé sur le fond (sous-titre de page) n'est plus protégé par un cadre : son contraste est
  vérifié par axe dans les parcours de bout en bout, sur le fond « Aurore ».
