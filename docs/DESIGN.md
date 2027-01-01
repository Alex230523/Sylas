# Design system « clair et calme »

Direction choisie le 3 décembre 2026 parmi quatre pistes (canvas « SYLAS — pistes de style », piste A) : fond gris très clair, cartes blanches arrondies, **un seul** accent bleu, une seule police en casse normale. Elle remplace le cockpit HUD sombre du 31 octobre 2026 ([ADR 0036](decisions/0036-theme-clair-et-calme.md), qui remplace en partie l'[ADR 0012](decisions/0012-interface-hud.md)).

**Depuis le 21 décembre 2026 (Communication V7, étape 03, [ADR 0056](decisions/0056-theme-givre-et-rail.md))** : fond abstrait derrière un cadre givré, rail anthracite compact, thème sombre et réglage d'apparence (section « Apparence » plus bas).

**Depuis le 23 décembre 2026 (style Givre, [ADR 0057](decisions/0057-style-givre.md))** : plus de grand cadre ; chaque carte est un panneau de verre posé sur le fond, le menu est en verre clair le jour et anthracite la nuit, la police est Plus Jakarta Sans. Maquettes validées par Alex : canevas « SYLAS — Aujourd'hui, avant et après » (toutes les pages, mode nuit, iPhone). Section « Style Givre » plus bas ; là où elle contredit une section plus ancienne, c'est elle qui dit vrai.

Tout est dans `src/app/globals.css` (jetons et classes) et `src/components/hud.tsx` (composants ; le fichier garde son nom d'origine pour ne pas changer les imports). Pas de bibliothèque d'interface : le CSS reste lisible, sans dépendance qui vieillit.

## Icône de l'application

L'icône est **l'orbe du briefing, bleue sur verre clair** (piste A du canevas « SYLAS — pistes de logo », choisie par Alex le 29 décembre 2026). Elle remplace l'orbe cyan sur fond noir du cockpit sombre.

| Fichier de `public/`           | Sert à                                                                             | Source                            |
| ------------------------------ | ---------------------------------------------------------------------------------- | --------------------------------- |
| `icon.svg`                     | Onglet du navigateur                                                               | lui-même                          |
| `icon-192.png`, `icon-512.png` | App installée (Dock du Mac, Android), notifications                                | `public/icon.svg`                 |
| `icon-maskable-512.png`        | Android, qui découpe l'icône : fond plein, orbe plus petite                        | `docs/icone/icon-maskable.svg`    |
| `apple-touch-icon.png`         | Écran d'accueil de l'iPhone, qui arrondit lui-même : fond plein, sans transparence | `docs/icone/apple-touch-icon.svg` |
| `apple-touch-icon-512.png`     | Dock du Mac (Safari › Ajouter au Dock) : la même, en 512 px                        | `docs/icone/apple-touch-icon.svg` |
| `favicon.ico`                  | Safari, qui ne lit pas une icône SVG : onglet, favoris, repli du Dock              | `public/icon.svg`                 |

Pour les refaire après un changement du dessin (`rsvg-convert`, paquet `librsvg`) :

```sh
rsvg-convert -w 512 -h 512 public/icon.svg -o public/icon-512.png
rsvg-convert -w 192 -h 192 public/icon.svg -o public/icon-192.png
rsvg-convert -w 512 -h 512 docs/icone/icon-maskable.svg -o public/icon-maskable-512.png
rsvg-convert -w 180 -h 180 docs/icone/apple-touch-icon.svg -o public/apple-touch-icon.png
rsvg-convert -w 512 -h 512 docs/icone/apple-touch-icon.svg -o public/apple-touch-icon-512.png
# favicon.ico (16, 32 et 48 px), avec ImageMagick :
for s in 16 32 48; do rsvg-convert -w $s -h $s public/icon.svg -o /tmp/fav-$s.png; done
convert /tmp/fav-16.png /tmp/fav-32.png /tmp/fav-48.png public/favicon.ico
```

`favicon.ico` et `apple-touch-icon-512.png` sont pour Safari sur le Mac (29 décembre 2026) : il ne lit pas une icône SVG, et sans image matricielle « Ajouter au Dock » dessine la première lettre du titre de la page. Non vérifié sur un Mac depuis l'environnement de développement : à confirmer par Alex.

Une app déjà installée garde l'ancienne icône : sur l'iPhone, la retirer de l'écran d'accueil puis la remettre ; sur le Mac, ouvrir l'app du Dock › Réglages › Général › Icône et choisir `public/apple-touch-icon-512.png`, ou la retirer du Dock et refaire Safari › Fichier › Ajouter au Dock.

## Couleurs (`:root`)

| Jeton                            | Valeur               | Usage                                                        |
| -------------------------------- | -------------------- | ------------------------------------------------------------ |
| `--bg`                           | `#EEF2F7`            | Fond de l'application                                        |
| `--panel`                        | `#FFFFFF`            | Fond des cartes, des champs, de la barre de navigation       |
| `--panel-raised`                 | `#F3F4F6`            | Survol, jauges vides                                         |
| `--text`                         | `#0F172A`            | Texte principal, titres des cartes                           |
| `--text-soft`                    | `#374151`            | Texte secondaire, liens de navigation                        |
| `--muted`                        | `#5B6472`            | Étiquettes, métadonnées, heures                              |
| `--accent`                       | `#1D4ED8`            | **Le seul accent** : ce qui est actif, sélectionné ou urgent |
| `--accent-soft`, `--accent-line` | `#EEF2FF`, `#C7D2FE` | Fond et bord de ce qui est actif (page courante, alerte)     |
| `--warn` (+ `-soft`, `-line`)    | `#B45309`            | À surveiller                                                 |
| `--danger` (+ `-soft`, `-line`)  | `#B91C1C`            | Critique, suppression                                        |
| `--success`                      | `#047857`            | Rétabli, réussi                                              |
| `--border`, `--border-strong`    | `#E4E7EC`, `#D0D5DD` | Bord des cartes ; bord des champs et des boutons             |
| `--shadow`                       | ombre de 1 px        | Pose les cartes sur le fond, sans relief marqué              |
| `--orb-light`, `--orb-mid`       | `#93C5FD`, `#3B82F6` | Dégradé de l'orbe, seulement là                              |

Jetons sémantiques ajoutés à l'étape 03 (redéfinis en sombre) : `--ok-soft/-line/-strong/-ink`, `--amber-soft/-ink`, `--danger-ink`, `--violet-soft/-ink`, `--pink-soft/-ink`, `--sky-soft/-ink`, `--orange` ; douceurs de C2 `--lemon` (#EDFA83, toujours avec `--lemon-ink`), `--peach` (#FFF1E3), `--blush` (#FCE6EA) ; rail `--rail`, `--rail-ink`, `--rail-muted`. **Une règle n'écrit plus de couleur** : elle prend un jeton, sinon elle sera fausse en sombre (seules exceptions : les couleurs de marque des canaux sur les pastilles d'avatar, et les dégradés des fonds intégrés).

Les couleurs des contextes (pastilles) viennent de la table `contexts` et ne servent qu'aux pastilles et aux bords d'agenda : jamais pour du texte courant.

Contrastes vérifiés (WCAG AA, 4,5:1 minimum) : `--muted` sur blanc 6,0:1 et sur `--bg` 5,6:1 ; `--accent` sur blanc 6,7:1 et sur `--accent-soft` 6,0:1 ; `--warn` sur blanc 5,0:1 et sur `--warn-soft` 4,8:1 ; `--danger` 6,5:1 ; `--success` 5,5:1.

## Typographie

- **Inter** (variable) pour tout, **en casse normale** : pas de capitales espacées, pas de `toUpperCase()` sur un libellé. Les chiffres (montants, heures, compteurs) prennent la classe `.mono` : Inter en chiffres de largeur égale, pour que les colonnes restent alignées.
- **JetBrains Mono** (`--font-code`) seulement pour le code, les jetons affichés et la saisie d'un code à usage unique.
- Servies par SYLAS (`src/app/fonts.ts`, `next/font/local`) : aucun appel à Google Fonts.
- Titre de carte : `h2.lbl`, 14 px, graisse 600, couleur du texte ; un complément à droite (date, compteur) en 12 px gris.

## Grille et cartes

- `.g` : grille de 12 colonnes, espacement de 20 px ; `.s2` à `.s12` : largeur d'une carte. Sur iPhone, une seule colonne, les plus urgentes en haut.
- `.panel` : carte blanche, bord de 1 px, coins de 14 px (`--radius`), ombre légère, 20 px de marge intérieure. Composant `<Panel id title aside span>` : le titre est relié à la carte (`aria-labelledby`).
- Menu latéral (`.side`, lot 14B ; rail depuis la V7, voir « Apparence ») : fixe à gauche, il reste en place quand la page défile. En haut la recherche ⌘K et les entrées du quotidien (Aujourd'hui avec les notifications non lues, Agenda, Tâches, Mails avec les mails à traiter, Contacts, Notes, Projets — une seule entrée Projets) ; un fin trait (`.side-sep`), sans titre ; puis les cinq sections (Santé et forme, Argent et papiers, Maison, Souvenirs et loisirs, SYLAS), qui se déplient en place sur leurs modules (la section de la page est ouverte d'office, Échap la replie). Déposer est un onglet de Documents, Courses un module de la Maison, Vacances le premier onglet de Voyages (plan unique, étape 02) ; en bas l'état de SYLAS (vers Réglages › Système), l'accès et l'heure. Sous 1024 px, il devient une barre du haut avec un bouton « Menu ».
- Onglets d'un module (`.tabs.module-tabs`) : en haut du contenu, posés par la mise en page d'après le plan du site (`src/components/shell/sitemap.ts`) ; une page ne pose plus ses onglets elle-même.
- Boutons (`.btn`) : fond blanc, bord gris, coins de 10 px ; `.primary` plein bleu, texte blanc ; `.danger` texte et bord rouges. Champs (`.input`, `.select`) : mêmes coins, anneau bleu pâle au focus.
- Menus déroulants (`.select`, 17 décembre) : la flèche du système est retirée (`appearance: none`) et remplacée par un chevron dessiné, à 14 px du bord droit, pour que tous les menus aient la même tête sur Mac, iPhone et Windows. Tout `<select>` porte la classe `select` ; un menu posé à côté d'un bouton dans un `.cluster` s'aligne sur le bas du bouton (le libellé au-dessus ne le décale plus).
- Grain (17 décembre) : un bruit très léger (`feTurbulence` en image de fond du `body`, opacité 9 %) donne du papier au gris du fond. Il ne touche ni les cartes ni le texte, et ne coûte aucune requête.
- Espacement dans une carte : deux blocs qui se suivent dans un `.panel` sont séparés de 12 px (règle commune), pour que les listes, les boutons et les lignes ne se collent plus.
- Alertes (`.alert[data-tone]`) : fond pâle et bord de la couleur du ton.

## Composants (`src/components/hud.tsx`)

| Composant     | Rôle                                                                                                     |
| ------------- | -------------------------------------------------------------------------------------------------------- |
| `Panel`       | Carte titrée du cockpit et des pages                                                                     |
| `StatusDot`   | Pastille d'état `ok` / `warning` / `critical` / `unknown`, avec texte                                    |
| `ContextChip` | Pastille d'un contexte (couleur + nom)                                                                   |
| `Orb`         | L'orbe SYLAS : respire au repos (`idle`), s'anime quand il réfléchit                                     |
| `Empty`       | État vide honnête (« aucun connecteur branché pour l'instant… »)                                         |
| `Avatar`      | Photo ou initiales, pastille du canal en bas à droite, disques décalés pour un groupe et « +N » (V7)     |
| `Tag`         | Étiquette : `project` teintée de la couleur du projet, `relation` en contour, `status` avec son ton (V7) |
| `TabLinks`    | Onglets par adresse, l'onglet courant marqué (`aria-current`) (V7)                                       |
| `Skeleton`    | Lignes de chargement, annoncées une fois aux lecteurs d'écran (V7)                                       |

`SplitPane` (`src/components/split-pane.tsx`, client) : deux colonnes et leur poignée ; souris, doigt et clavier (flèches de 8 px, Début et Fin aux bornes), double-clic pour la largeur de départ, largeur mémorisée par écran et par format (`messages@large`, `messages@bureau`). Plages de départ : dossiers 176–320 px, liste 292–520 px. Branchée sur Messages ; Mails la reçoit à l'étape 05.

Classes utilitaires : `.stack` (pile verticale), `.cluster` (ligne qui passe à la ligne), `.btn` (`.primary`, `.small`, `.danger`), `.input`, `.field`, `.chip`, `.alert[data-tone]`, `.table` (colonne secondaire masquée sur téléphone : `.wide-only` ; ce qui la remplace, visible seulement sur téléphone : `.narrow-only`), `.list`, `.row`, `.tiny`, `.muted`, `.soft`, `.sr` (lecteurs d'écran seulement).

Graphiques (lot 4, `.chart`, `.chart-tick`, `.chart-value`, `.chart-tip`) : une série = un trait de 2 px dans l'accent, un voile à 10 %, un point final cerclé de la couleur de la carte, la valeur de fin écrite à côté ; grille et axes en filets du ton des bordures ; le texte garde les encres du texte, jamais la couleur de la série. Survol ou flèches du clavier : un réticule et une bulle (valeur d'abord, mois ensuite) ; « Voir les valeurs » ouvre le tableau, pour lire sans survol. Exemple : `src/components/finances/net-worth-chart.tsx`.

### Boutons-liens (1er janvier 2027)

Un lien qui est **seul** se dessine en bouton, le même partout : `LinkButton`, qui rend le `.btn.small` de toujours. Sont concernés : les raccourcis d'un en-tête de page, les sauts vers une partie de la page, les retours, les « tout voir » d'un bloc (en bas à droite, `.row-end`), les « en ajouter ». Une rangée s'écrit avec `LinkButtons` : sur téléphone, une seule ligne qui défile, boutons de 44 px.

- `count` : ce qu'il y a à traiter, en pastille pleine (rien si zéro) ; lu « 3 à traiter ». Un simple total reste dans le libellé.
- `current` : la page où l'on est (fond bleu clair).
- `icon` : `back` et `next` disent un sens, `settings` mène à un réglage. Jamais de flèche « → » ou « ← » écrite dans un libellé.
- Dans une rangée : ce qu'il y a à traiter d'abord, le réglage au bout.

Restent des liens texte : le nom d'une ligne qui ouvre sa fiche (une tâche, une personne) et un mot dans une phrase. Les flèches qui ne sont pas des boutons (un trajet « A → B », une marche à suivre) ne changent pas.

Un bloc qui se déplie (« Ajouter une étape », « Changer l'horaire ») porte `<summary className="btn small">`. Un vrai `<button>` prend son icône avec `ButtonIcon`.

`tests/unit/liens-boutons.test.ts` refuse toute flèche dans un libellé et nomme, un par un, les liens texte voulus avec leur raison.

## Casquettes (lot 14B)

Chaque contexte a sa couleur, une **donnée** (Réglages › Contextes), transmise par `--chip` : Tigerstorm orange `#EA580C`, Prêt vert foncé `#166534`, sport gris `#4B5563`, perso rose `#BE185D`, santé vert `#047857`, Parasport Manager bleu `#0369A1`. Elle marque le bord d'un rendez-vous, d'une échéance ou d'une carte de projet, jamais un texte : le nom du contexte est toujours écrit à côté.

## Page Aujourd'hui (lot 14B)

- **En haut** (`.today-top`, collé en haut, plan unique 08) : le **ruban bleu « Prochaine chose »** (`.next-up`) — le rendez-vous ou la tâche à heure fixe en cours, sinon la suivante, un compte à rebours, et, quand ils sont connus, le départ, le moyen, la durée (un vrai train d'iRail) et la météo à l'heure du trajet ; l'itinéraire si le rendez-vous a un lieu — et, à côté, **Mode concentration** en bouton blanc (`.focus-out`). Pas de titre visible : le `h1` « Aujourd'hui, <date> » est pour les lecteurs d'écran, la date est dans le titre du briefing. Passé minuit, la page se relit une fois (`router.refresh`, sans recharger).
- **Briefing** (deux tiers) : orbe, phrase d'accueil avec les chiffres du jour, **trois points saillants** tirés du briefing (`briefingHighlights`), le texte entier à déplier, **Parler à SYLAS** et **Écouter · N min** côte à côte, **Archives** en titre de panneau. **Météo et citation** (un tiers) sur fond bleuté (`--accent-soft`).
- **Composition** (plan unique 09) : capture pleine largeur (Tâche, Note, Rendez-vous avec aperçu modifiable) ; à gauche fil, sport, À valider, **À traiter** (étape 10B, `todo-card.tsx` : pastilles de filtre, rangées à filet avec icône teintée, d'après la maquette Givre ; remplace « Mails à traiter » et « Qui attend quoi »), Notifications ; à droite À savoir, remarque, habitudes, Tâches, puis les panneaux repliables (`FoldPanel`) des prises et des trains ; Semaine, Finances, Projets et Hall of Fame en pleine largeur.
- **Fil** (plan unique 10, `.feed`) : heure, point de casquette (plein = rendez-vous, cerclé = tâche), titre et seconde ligne, badge et action à droite, hors du bouton de la ligne. Ligne « Maintenant » au trait bleu de 2 px ; imminent sur `#EEF2FF` ; passé non fait atténué ; fait ou annulé barré.
- **Rangées compactes** (plan unique 11, `.facts-list`) : puce typée (`.fact-kind`, une couleur par sorte : Mail, Slack, Tâche, Seuil…), titre et source dessous (`.fact-source`), âge (`.fact-age`, orange puis rouge), action au bout. Sur téléphone, la rangée passe à la ligne. Tâches : En retard, Aujourd'hui, En attente d'une réponse, puis « À venir » replié (`<details>`). « Relancer » ouvre un message préparé (`PrepareMessage`), jamais envoyé.
- **Santé générale** (plan unique 12, `.health-grid`) : six tuiles en 3 × 2 (2 colonnes sous 900 px) — libellé, valeur et unité, petite courbe grise coupée là où une période manque, évolution en texte neutre (pas de vert ni de rouge : SYLAS ne juge pas une mesure). Verrouillée : un encadré pointillé (`.health-locked`) et « Déverrouiller ».
- **Moment** (Matin, Journée, Soir) et **casquette** : deux groupes de boutons `aria-pressed`. Le moment choisit le bloc du haut (`data-for`) ; la casquette masque ce qui appartient à une autre (`data-hat`). Rien n'est relu.
- **Fenêtre de détail** (`Dialog`, `src/components/dialog.tsx`, classe `.sheet`) : l'élément `<dialog>` natif, pour le focus piégé, Échap et le retour du focus.
- **Bouton « + Ajouter » et fenêtres de saisie** (1er janvier 2027, `AddMenu` et `DialogButton`, `src/components/add-menu.tsx`) : une page montre des synthèses, pas des formulaires. Un seul bouton bleu « + Ajouter » en haut à droite de la page ouvre un menu (`.add-menu-list`, lignes de 44 px) ; chaque ligne ouvre son formulaire dans une fenêtre (`.sheet`, `.sheet.wide` pour un formulaire à colonnes). Une seule chose à ajouter : bouton direct. Modifier une ligne : bouton « Modifier » sur la ligne, même fenêtre déjà remplie. La fenêtre se ferme quand l'enregistrement réussit et la confirmation s'écrit à côté du bouton. Un formulaire ne se pose plus dans la page, et aucun n'est retiré.
- **Fenêtre d'une ligne du fil** (plan unique 18, maquette M6, `FicheHost`, `.sheet.fiche`) : carte blanche arrondie sur voile gris ; badge gris en haut à gauche (`.fiche-tag`), croix de 44 px à droite, titre puis date, détails en deux colonnes (libellé gris, valeur), « Lié dans SYLAS » en rangées bordées de 44 px avec chevron bleu (`.fiche-link`), une action principale bleue et une seconde blanche. Pendant la lecture, ce que le fil sait déjà s'affiche ; une erreur s'écrit au-dessus, avec « Réessayer ». Plan unique 19 : une action impossible est omise et sa raison s'écrit sous les actions (`.fiche-unavailable`) ; « Écrire un message » ouvre un brouillon dans la fenêtre (`.fiche-draft`), à copier ; dans « À savoir », la ligne qui ouvre une fenêtre a l'air d'un lien (`.fact-open`). Plan unique 20 : dans une fenêtre de santé, le détail médical n'apparaît qu'après une reconfirmation de moins de 30 minutes ; sinon, et dès qu'elle expire fenêtre ouverte, un encadré gris (`.fiche-locked`) le dit et propose « Déverrouiller », sans fermer la fenêtre. Plan unique 21 : « Copier » (une communication) dit ce qui est copié sous les actions et garde la fenêtre ouverte ; « Reporter » remplace les actions par un champ de date et un bouton bleu, avec « Retour à la fiche ». Dans une liste de mails, l'échéance d'une facture est un bouton souligné de la couleur de l'échéance (`.due-open`) qui ouvre sa fenêtre. Plan unique 22 : une action sur plusieurs éléments (« Tout valider ») remplace d'abord les actions par « Avant de confirmer » — le périmètre et ce qui est incertain, en liste (`.fiche-scope`) — puis un bouton bleu « Valider les N » et « Retour à la fiche » ; une rangée de « Lié dans SYLAS » peut créer l'élément lié (chevron « + »). Dans « Qui attend quoi », le titre d'une ligne ouvre sa fenêtre (`.fact-title-open`, souligné discret) ; les listes de mails ont un bouton « Aperçu ».
- **Bulles des projets** (`.bubble`) : rouge (aujourd'hui ou en retard), jaune (à faire, pas urgent), bleu (rendez-vous de la semaine), vert (tout est en ordre) ; le chiffre est écrit, et le sens est dit aux lecteurs d'écran.
- **Fenêtre d'une adresse** (`RouteDialog`, `src/components/route-dialog.tsx`) : une carte de projet ou « Historique » ouvre son adresse par-dessus la page (`@modal`) ; fermer revient en arrière. Ouverte directement, la même adresse est une page entière. Ses vues (7 jours, 1 mois, 1 an) se choisissent sans recharger (`Switcher`) : changer d'adresse refermerait la fenêtre.
- **Historique des habitudes** (plan unique 23, maquette M4, `.habit-grid`) : titre « Habitudes · {période} » ; cases vert foncé ✓ (fait), menthe ½ (à moitié), grises (pas fait), pointillées « ? » (mesure absente), en tirets (pas prévu), vides (à venir) ; l'état est aussi écrit pour les lecteurs d'écran. Colonne Série, légende des états montrés. Trois graphes (`.habit-charts`) avec leur unité : barres vertes si la cible est tenue, couleur d'accent si à moitié, orange pour un dernier écran trop tard, trait au ras pour un jour sans mesure, ligne pointillée de cible. Sur Aujourd'hui, une jauge (`meter`, `.habit-measure`) et la quantité (« 5 / 10 pages »).
- **Semaine** (`.week-grid`) : sept colonnes qui défilent sur téléphone ; « Conflit » et « Journée chargée » sont écrits en toutes lettres, en étiquettes. Aujourd'hui : fond bleu très pâle, jour en bleu et étiquette « Aujourd'hui » (plus de fond jaune, qui se confondait avec une journée chargée). Depuis le plan unique 16 : rendez-vous teintés de leur casquette avec bord gauche et heure au-dessus (`.week-time`), échéances en tête sur fond ambré, rendez-vous en conflit encadrés en rouge avec « · conflit », créneau proposé en pointillés (`.week-preview`). La proposition (`.week-suggestion`) : « Déplacer » en vert, « Laisser » qui déplie « Ignorer cette proposition » / « Accepter ce chevauchement », « Ouvrir l'agenda ».
- **Hall of Fame** (plan unique 17, `.hall-band`) : bandeau bleu nuit `#111827`, cartes `#1F2937` avec photo (couverture d'un voyage, lue par la route gardée des voyages) ou visuel neutre (un signe par sorte, `.hall-visual`), étiquette dorée `#FCD34D`, titre blanc, détail gris clair. Le souvenir d'il y a un an vient en premier, bord doré, plus large ; la rangée défile au doigt (arrêt sur chaque carte) et laisse dépasser la carte suivante. Une photo refusée garde le visuel neutre avec « Photo indisponible ». L'élément ouvert depuis une carte (`[data-target]`, `TargetMark`) est encadré et reçoit le focus.

- **Projets** (ancien « Méga hub », 17 décembre) : la page `/hub` s'appelle Projets ; les cartes des casquettes-projets (Tigerstorm, Parasport Manager, Prêt, Volte) y sont en tête, puis les applications branchées. Les réglages correspondants s'appellent Réglages › Applications. Homestead, perso, santé et sport ne sont pas des projets.
- **Notes** (17 décembre) : la liste est une grille de cartes (`.note-cards`) avec, sur chaque carte, épingler et supprimer en un geste (boutons d'icône de 44 px, nom pour les lecteurs d'écran) ; l'éditeur perd ses bords tant qu'on n'écrit pas, et sa barre d'outils reste collée en haut.

Carte du monde (lot 6) : fond Protomaps en variante « light », boutons de zoom aux couleurs de SYLAS.

## Page Finances (plan unique 26)

Maquette M7. En tête, le mois et les comptes montrés (« Décembre 2026 · comptes Perso, synchronisés il y a 2 h »), le choix des comptes (`.fin-scope`, un périmètre à la fois), puis quatre vues (`Switcher`) : **Vue rapide**, **Solde prévu**, **Catégories**, **Abonnements**. Vue rapide : quatre cartes blanches (`.fin-cards`) dans l'ordre solde, prévu, entrées, sorties, chacune avec une pastille « réel », « prévu » ou « réel + prévu » ; dessous, environ 62 % pour neuf paires de barres (`.flow-bars` : entrées bleu `#1D4ED8`, sorties orange `#E8891C`, pleines pour le réel, teintes claires pointillées pour le prévu, mois en cours en gras, trait vertical avant les mois prévus, légende, tableau pour les lecteurs d'écran) et 38 % pour la liste datée des 30 jours (`.fin-upcoming`, entrées en vert). Sous 900 px, deux cartes par rangée et une colonne. Patrimoine net, budgets, à classer, dépassements, banques et historique restent dessous.

## Agenda (plan unique 13)

- Un clic sur un rendez-vous ouvre sa **fenêtre** (`EventWindow`, `.event-window`) à côté du bloc : à droite s'il y a la place, sinon à gauche, toujours entière à l'écran (`placeWindow`) ; sous 700 px, un panneau en bas. Le formulaire est celui de la fiche ; la fiche complète reste à un lien, et un clic avec Cmd ou Ctrl l'ouvre directement. « + Nouvel événement » ouvre la même fenêtre ; son titre reste « Nouvel événement » tant que le champ est vide, et rien n'est écrit avant « Enregistrer ».
- Blocs courts (`data-size`) : moins de 30 minutes, une ligne avec l'heure compacte (« 9:05 ») puis le titre ; 10 minutes ou moins, le titre seul. Au focus clavier, le bloc s'agrandit et montre l'heure, le lieu et le calendrier (`.event-more`, lu aussi par les lecteurs d'écran).

- **Gestes** (plan unique 14) : tracer sur la grille vide (souris, ou appui long au doigt puis glisser) dessine « Nouvel événement » en pointillés (`.slot-draft`) et ouvre la fenêtre de création préremplie ; glisser un rendez-vous montre sa place d'arrivée (`.slot-move`), deux lignes pointillées et les deux heures, le bloc d'origine pâli. Échap annule. Une date d'une série, un calendrier en lecture seule ou un rendez-vous sur plusieurs jours ne bougent pas, et une phrase dit pourquoi.

- **Chevauchements** (plan unique 15) : sous la grille, la liste de la semaine (`.overlap-list`), bord orange ; avec une activité flexible (salle, habitude, sport), gris discret. Avant d'écrire un rendez-vous qui en chevauche un autre (création, déplacement), trois choix (`.overlap-prompt`) : « Garder les deux cette fois », « Déplacer », « Annuler ». Les paires gardées se replient sous « Chevauchements gardés », avec « Réactiver l'alerte ».

## Plan 3D du Homestead (lot 10)

La scène suit le guide esthétique de la page Notion « Projet Homestead » (« gris, bois, verdure, arches, cours d'eau ») en version **méditerranéenne douce** : pierre grise `#D9D3C7`, enduit clair `#EFEBE4`, bois `#C9A57A`, tuiles `#C98B6B`, toits végétalisés `#9DBB8C`, eau `#7FB4F5`, feuillages vert olive, sol `#DCE6D2`, ombres douces du soleil. Ces matières vivent dans `src/components/homestead/plan/scene.ts` (WebGL ne lit pas le CSS) ; la partie choisie prend la couleur d'accent. En vue réseau, le reste s'efface (plus clair, translucide) et les lignes du réseau ressortent, chaque sorte avec sa couleur **et** son trait (plein, tirets), toujours accompagnée d'une légende écrite. Les fenêtres flottantes sont des cartes blanches à ombre portée ; sur téléphone, elles s'empilent sous la vue.

## Téléphone

Sous 700 px, une barre d'onglets fixe en bas (`.tabbar`, maquette « Sur iPhone ») : Aujourd'hui, Agenda, le « + » bleu rond qui mène à la capture, À traiter, Tout (ouvre le menu). Le menu latéral reste la barre du haut. Le contenu garde 96 px en bas, plus la zone de sécurité de l'iPhone.

## Mode concentration

La seule page sombre de SYLAS (`.focus-page`, maquette « Version 3 ») : fond `#0F172A`, texte `#F8FAFC`, secondaire `#94A3B8`, anneau du minuteur `#38BDF8`, « Terminé » vert `#16A34A`. Elle couvre tout l'écran ; le menu latéral ne s'affiche pas sur `/concentration`.

Plan unique 24 (maquette M5) : deux colonnes et grand titre ; au-dessus du titre, le badge casquette · projet et, si le projet est un dossier, sa date de dépôt (`.focus-badges`) ; en haut, l'heure de fin (« jusqu'à 15 h 05 ») et, **seulement** si un téléphone abonné peut sonner, « notifications de SYLAS retenues sur ton téléphone, sauf les urgentes » ; en bas à gauche, ce qui vient ensuite et le départ quand un train réel est connu ; en bas à droite, ce qui est arrivé pendant la séance, puis le total. À zéro, le minuteur s'arrête sur « 00:00 » sans rien cocher. Une autre séance ouverte se signale dans un cadre (`.focus-other`). Sur Aujourd'hui, le bouton devient « Mode concentration · en cours ».

## Annuaire des contacts (Communication V7, étape 04)

- **Carte personne** (`.person-card`, 190 à 220 px) : portrait de 44 px, nom (le lien couvre la carte), fonction et organisation, case de sélection et bouton « … » au-dessus du lien ; sous un filet, les champs choisis (deux étiquettes et +N, coordonnée principale, dernier échange…). Aucune ligne vide pour une donnée absente. Sélectionnée : bord bleu.
- **Menu d'actions** (`.context-menu`, `role="menu"`) : clic droit, « … », Maj+F10, touche Menu ou appui long ; flèches, Début, Fin, Échap (le focus revient au bouton). Il cible sans ouvrir.
- **Bande des favoris** (`.favorites-band`) : portraits de 48 px, défilement au doigt et par flèches, masquée si vide.
- **Fiche personne** : `.view-switch` (Basique · Relationnelle · Géographique, trois pilules de même hauteur, l'active en anthracite), puis les onglets de la vue Basique ; Aperçu en deux colonnes (`.person-overview`, 32 % entre 300 et 380 px à gauche) ; liste des voisins de 248 px (`.person-neighbours`, à partir de 1 280 px), la personne courante en citron (`--lemon`, encre `--lemon-ink`).
- **Panneaux déroulants** (`.filter-menu`, `.more-menu`) : un `<details>` qui se referme après un choix (clé par état de l'adresse).

## Style Givre (ADR 0057)

| Jeton                                         | Jour                                        | Nuit                       | Usage                                                                     |
| --------------------------------------------- | ------------------------------------------- | -------------------------- | ------------------------------------------------------------------------- |
| `--card`                                      | blanc à 64 %                                | `#161C30` à 64 %           | Fond d'une carte (`.panel`) ; l'opacité vient du réglage « Transparence » |
| `--card-edge`, `--card-shadow`, `--card-blur` | liseré blanc, ombre de 50 px, flou de 28 px | liseré à 10 %, ombre noire | Le verre d'une carte                                                      |
| `--tile`, `--tile-edge`, `--tile-shadow`      | blanc à 60 %                                | blanc à 6 %                | Tuile posée dans une carte (chiffre, bandeau)                             |
| `--pill`, `--pill-ink`, `--pill-shadow`       | `#0F172A`, blanc                            | blanc à 14 %, blanc        | Ce qui est actif dans un menu (page courante, onglet du bas)              |
| `--accent-solid` (+ `-strong`, `-ink`)        | `#1D4ED8`                                   | `#2F5BEA`                  | Le bleu plein des boutons d'action, le même jour et nuit                  |
| `--hero`, `--hero-shadow`                     | dégradé bleu → violet                       | le même                    | « Prochaine chose », le seul bloc plein                                   |
| `--rail*`                                     | verre clair, encre sombre                   | anthracite, encre claire   | Le menu                                                                   |

- **Texte** : six tailles, `--fs-meta` 12, `--fs-small` 13, `--fs-body` 15 (texte courant), `--fs-title` 17 (titre de carte), `--fs-lead` 22, `--fs-page` 40 (titre de page, 30 sur téléphone, graisse 700, interlettrage serré).
- **Rayons** : `--radius-small` 12, `--radius` 16, `--radius-tile` 22, `--radius-card` 28, `--radius-pill` (boutons, pastilles). **Espacement** : `--gap` 24 px entre les cartes, 24 px dans une carte.
- **Carte** (`.panel`) : le verre est sa couche `::before` (jamais la carte elle-même, voir l'ADR). Une carte n'a donc ni fond ni bord propres : ne pas lui en redonner dans une règle de page.
- **Boutons** : pastilles ; `.primary` en `--accent-solid` avec une ombre bleue légère. **Onglets d'un module** : soulignés, l'actif en bleu avec un trait de 2 px.
- **Menu** : panneau flottant de 232 px (72 px replié), page courante en pastille pleine. **Téléphone** : barre du haut en verre, barre du bas flottante et arrondie, onglet courant en pastille.
- **Couleur** : discrète. Elle vit dans les points, les pastilles et les étiquettes ; « fait » est un V blanc sur vert ; un objectif atteint prend un contour vert et un halo, pas un fond plein.
- **Garde-fou** : `tests/unit/design-jetons.test.ts` plafonne les couleurs en dur, les tailles de texte et les rayons de la feuille.

### Projet ouvert et Notes (lots 3B et 3C)

- **Projet en page entière** (`.project-page`) : pas de grand cadre. L'en-tête est une carte teintée à la couleur du projet (`--chip`), le titre a la taille d'un titre de page ; chaque partie (`.pw-section`) est une carte en verre ; les tuiles sont en verre, la couleur du projet n'y est qu'un liseré de 3 px. La fenêtre ouverte depuis Aujourd'hui (`.sheet.project`) ne change pas.
- **Notes** : `.notes-layout`, les cartes à gauche et le classement (`.notes-side` : Projets, Catégories) à droite à partir de 1 100 px, en liste. Sur un écran étroit, le classement reste au-dessus des cartes, en pastilles : il vient donc d'abord dans la page.

### Aujourd'hui (lot 2A)

- **En-tête** `.today-head` : le titre est la date, la semaine dessous ; à droite la pastille `.today-weather` et « Mode concentration ».
- **Première rangée** : le résumé du matin sur deux tiers, la carte `.next-up` (« Prochaine chose », fond `--hero`, encre `--hero-ink`) sur un tiers. C'est le seul bloc plein de la page.
- **« Maintenant »** dans Ma journée : un bandeau entouré (`.feed-now`) avec sa pastille à droite, pas un simple filet.
- Sous 900 px, une seule colonne : titre, mode concentration, saisie, résumé, prochaine chose.

### Fiches et Hall of Fame (lot 6)

- **Titre d'une fiche** (`.page-title.detail-title` : tâche, rendez-vous, voyage, livre, objet, projet de tâches, élément) : l'écriture du titre de page, à 30 px, parce qu'un titre de fiche peut être long. Plus de taille écrite dans la page.
- **Trophées** (`.trophies li`) : des tuiles en verre arrondies, un liseré ambre en haut.
- Maison, Courses, Inventaire, Bibliothèque, Homestead, Documents, Voyages, Streameo et les Réglages n'ont demandé aucun style propre : ils sont faits de `.panel`, donc en verre depuis le socle.

### Mails, Messages et Contacts (lot 4)

- **Menu des vues** (`.mail-nav`, partagé par Mails et Messages) : posé sur le fond, sans cadre ; la vue active est une pastille claire.
- **Liste et fil ouvert** : des cartes arrondies (`--radius-card`), presque opaques (94 %) : leurs en-têtes et leur compositeur sont collants et doivent cacher ce qui défile dessous. Pas de flou sur ces cartes.
- **Contacts** : la liste est une carte en verre, les cartes de personnes des tuiles (`--tile`).

### Graphique en barres chiffrées (page Sport)

- `.run-gym` : une colonne par semaine, deux séries empilées (course `--orange`, salle `--violet-ink`), en teinte claire ; la semaine en cours plus soutenue et cernée de sa couleur.
- **Le chiffre est dans la barre**, dans la couleur du texte (lisible en clair et en sombre) ; une barre trop basse l'affiche au-dessus. Sur téléphone, le chiffre rétrécit pour tenir.
- Le graphique est une image pour un lecteur d'écran, avec son résumé ; « Voir les valeurs » ouvre le tableau.

### Aujourd'hui (lot 2B)

- **Pastilles** : « fait » est un V blanc sur vert (`--success`) ; « prévu » un anneau en pointillé bleu ; « manqué » un anneau en pointillé gris ; « repos » un point. Mêmes signes pour les habitudes (`.habit-circles`) et la semaine de sport (`.sport-mark`). L'état s'écrit toujours aussi en toutes lettres pour un lecteur d'écran.
- **Objectif atteint** : un contour vert (`--ok-line`) et un halo, jamais une tuile coloriée.
- **Tuiles** de Finances, de Projets et de sport : `--tile`, `--tile-edge`, `--radius-tile`. La couleur vit dans le chiffre ou dans un liseré de 3 px.
- **« Les 7 prochains jours »** commence aujourd'hui ; la colonne du jour est cernée de bleu et porte l'étiquette « Aujourd'hui ».
- **Tâches** : en pleine largeur sous « À traiter », groupes côte à côte ; l'ajout est un « + » discret (`.task-add`) qui déplie la saisie.
- **Données de santé dans une ligne de sport** : seulement zone santé ouverte, dans un composant client qui les retire à l'expiration.

### Agenda et Tâches (lot 3A)

- **Agenda** : la grille `.week` est une carte en verre arrondie ; un rendez-vous est une petite carte claire dont la couleur vit dans le liseré de gauche ; la colonne du jour porte l'étiquette « Aujourd'hui ». Les dimensions de la grille ne changent pas (le glisser-déposer en dépend).
- **Tâches** : `.tasks-layout`, la liste à gauche (deux tiers) et `.tasks-side` à droite à partir de 1 100 px : « Par casquette » (`.context-bars`), « En attente de » et « Revient dans les 7 jours » (`.side-rows`). Dessous sur un écran étroit.

### Agenda : vues et filtre par calendrier

- **Vues** (`.agenda-views`) : trois liens « Jour », « 7 jours », « Mois » ; la vue en cours est une pastille pleine (`--accent-solid`) en gras. La grille `.week` prend le nombre de jours reçu (`--week-days` : 1 ou 7).
- **Filtre** (`.cal-filters`) : une pastille de 44 px par calendrier, point à la couleur de la casquette. Masqué : texte barré et point creux, jamais la couleur seule.
- **Mois** (`.month`) : carte en verre comme `.week`, sept colonnes ; aujourd'hui est une pastille pleine sur le numéro ; les jours des mois voisins sont en retrait ; trois rendez-vous par case (`.month-event`, couleur dans le liseré), puis « + N autres » vers la vue Jour. Sous 700 px, la case ne garde que le jour et le nombre de rendez-vous.

### Sport, Santé et Finances (lot 5)

- **Tuiles de chiffres** (`.money-kpis`, `.sport-overview-tile`) : en verre partout. Un ton (bon, à surveiller) ne colorie plus la tuile : il se lit dans un liseré de 3 px en haut, et le chiffre garde sa couleur.
- **Bandeau d'alerte** (`.alert`) : du verre, la gravité dans un liseré de 4 px à gauche (bleu, ambre, rouge), plus de fond plein.
- **Sport** : la page s'ouvre sur « Sport, cette semaine », le même composant que sur Aujourd'hui.
- **Santé** : les habitudes du jour sont en pastilles (`compact`), comme sur Aujourd'hui.

### Liste de courses : rayons et mode magasin

- **Rayons** (`.aisle`) : un petit titre par rayon avec son nombre d'articles, dans l'ordre du magasin ; un rayon vide n'apparaît pas.
- **Mode magasin** (`.shopping[data-store]`) : chaque article est une tuile de 60 px de haut au moins, texte en `--fs-lead`, case de 28 px ; `.shop-progress` donne « 3 sur 12 dans le panier » et une barre verte. Rien d'autre à l'écran que la liste.
- **Souvent achetés** (`.frequent-list`) : des boutons de 44 px, « + Lait ».

## Apparence (Communication V7, étape 03)

- **Réglages › Apparence** (`/reglages/apparence`) : thème Système (par défaut), Clair ou Sombre ; fond Aurore (par défaut), Brume, Uni ou une image importée (JPEG, PNG ou WebP, 4 Mo, recadrée au centre, privée, supprimable) ; transparence de 0 à 60 % (36 % par défaut depuis le style Givre). Chaque choix s'essaie sur la page même ; « Appliquer », « Annuler », « Réinitialiser ».
- **Sans éclair** : la mise en page racine pose thème, fond, verre et rail sur `<html>` ; « Système » suit l'appareil par la requête média, sans rechargement.
- **Fonds intégrés** : dégradés CSS originaux, sans texte ni fichier (Aurore : courbes turquoise et bleu pétrole à gauche, menthe à droite, pêche, or et lilas en haut). Ils n'apparaissent que sur ordinateur ; sur téléphone, le contenu n'a pas de cadre.
- **Cadre givré** (`.content` sur ordinateur) : coins de 24 px, liseré blanc translucide de 1 px, flou de 26 px, la moitié du taux de transparence (contraste du texte posé dessus).
- **Le verre est une couche, jamais le parent** : le flou du cadre et des panneaux est porté par leur `::before`, derrière le contenu. Un `backdrop-filter` (comme un `filter` ou un `transform`) posé sur un parent devient le repère des éléments `position: fixed` qu'il contient : les fenêtres de l'agenda et les menus se décaleraient. `v7-apparence.spec.ts` vérifie que le cadre n'en porte pas.
- **Verre des panneaux** (`.pane[data-surface]`) : `folders` au taux et 26 px de flou, `list` à 70 % du taux et 22 px, `reader` à 2 % au plus ; `.paper` (contenu d'un mail) toujours opaque. Opaque à 0 %, avec `prefers-reduced-transparency`, ou sans `backdrop-filter`.
- **Rail** : anthracite, arrondi, icônes blanches, marqueur actif blanc. Compact 72 px par défaut, déplié 216 px par le bouton en haut du rail, choix mémorisé. En compact, une section s'ouvre en volet à côté du rail, au clic ou au clavier, jamais au survol (Échap le ferme et rend le focus) ; une infobulle donne le nom au survol (400 ms) ou tout de suite au clavier.
- **Grille et type** : grille de 4 px ; titres 20/26, noms 14/20, métadonnées 12/16 (`--type-title`, `--type-name`, `--type-meta`) ; rayons 10 px (sélection) et 14 px (panneau flottant) ; cibles de 44 px.

## Projet ouvert : onglets et blocs (24 décembre)

- **Onglets** (`.tab-buttons` dans `.tabbed`) : des boutons à l'allure des `.tabs`, l'onglet en cours en gras et souligné. Un bloc dit où il se montre avec `data-tabs="ensemble finances"` sur un `.pw-tab` ; rien n'est rechargé.
- **Depuis ta dernière visite** (`.pw-since-list`) : une pastille par changement.
- **Santé technique** (`.pw-tech`) : une tuile par mesure, l'état en mots, un liseré à gauche (vert, orange, rouge, gris quand on ne sait pas).
- **Feuille de route** (`.pw-roadmap`) : une ligne par élément, l'état en mots dans une pastille `.pw-state`.

## Mouvement

Jetons de durée (V7, M9), une seule courbe `--ease: cubic-bezier(0.2, 0.8, 0.2, 1)` : survol `--t-hover` 120 ms, nouveau fil `--t-thread` 150 ms et 4 px (`.enter-thread`), menu `--t-menu` 130 ms (`.enter-menu`), fiche `--t-card` 230 ms (`.enter-card`), éditeur de sélection `--t-editor` 180 ms (`.enter-editor`), suggestion acceptée `--t-suggest` 160 ms (`.enter-suggest`). Pas de transition universelle : chaque règle nomme ce qu'elle anime. Avec `prefers-reduced-motion`, toutes ces durées tombent à 0.

L'orbe respire doucement. `prefers-reduced-motion` coupe toutes les animations.

Des effets légers, jamais plus d'une seconde (`src/components/effects.ts`, sans bibliothèque) :

- **Boutons** (`.btn`) : au survol, ils se soulèvent d'un pixel avec une ombre douce (teintée de bleu pour le bouton principal) ; au clic, ils s'enfoncent. Les cases des tâches se colorent au survol et rebondissent quand on les coche.
- **Confettis** : une petite gerbe quand une tâche est faite (case, ou « Terminé » du mode concentration) et quand une proposition est validée. Elle part de l'endroit du clic, même si la ligne quitte la liste.
- **Avion de papier** : un message qui part (« Envoyer » d'un mail, question à l'assistant, tâche ajoutée) s'envole du bouton, avec une onde discrète.

Ces effets vivent sur un calque décoratif (`aria-hidden`, sans clic) et ne disent jamais seuls qu'une action a réussi : le message de confirmation reste écrit.

## Accessibilité (WCAG 2.2 AA)

- Un `h1` par page ; titres de cartes en `h2`.
- Lien « Aller au contenu », focus toujours visible (contour bleu), cibles d'au moins 44 px.
- Palette ⌘K : motif combobox + listbox de l'ARIA APG, entièrement au clavier.
- Les états ne reposent jamais sur la couleur seule : texte ou icône à côté.
- Les tests de bout en bout passent axe (règles WCAG 2.0/2.1/2.2 A et AA) sur l'installation, la connexion, le cockpit et la fiche d'un élément. axe ne remplace pas un essai avec VoiceOver.
- Un tableau qui défile dans son cadre (`.table-wrap`) s'atteint au clavier : s'il ne contient ni lien ni champ, le cadre porte `tabIndex={0}`, `role="group"` et `aria-label="Tableau : …"`. `tests/unit/tableaux-clavier.test.ts` le vérifie.

## À venir

Version iPhone de la maquette dans ce style ; orbe qui pulse au rythme de la voix. Le thème sombre existe depuis la V7 (étape 03).
