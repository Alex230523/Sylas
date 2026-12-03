# Design system « HUD »

Direction choisie le 31 octobre 2026 (maquette « SYLAS — Cockpit HUD ») : un cockpit façon salle de contrôle, sur fond presque noir, avec un **seul** accent cyan électrique, des chiffres en police à chasse fixe, et SYLAS incarné par une orbe lumineuse.

Tout est dans `src/app/globals.css` (jetons et classes) et `src/components/hud.tsx` (composants). Pas de bibliothèque d'interface : le CSS reste lisible, sans dépendance qui vieillit.

## Couleurs (`:root`)

| Jeton               | Valeur             | Usage                                                        |
| ------------------- | ------------------ | ------------------------------------------------------------ |
| `--bg`              | `#0A0A0C`          | Fond de l'application                                        |
| `--panel`           | `#0F1013`          | Fond des panneaux                                            |
| `--panel-raised`    | `#15161A`          | Survol, éléments surélevés                                   |
| `--text`            | `#EDEDF0`          | Texte principal                                              |
| `--text-soft`       | `#B4B4BC`          | Texte secondaire                                             |
| `--muted`           | `#8A8A93`          | Étiquettes, métadonnées                                      |
| `--accent`          | `#22D3EE`          | **Le seul accent** : ce qui est actif, sélectionné ou urgent |
| `--warn`            | `#F5A524`          | À surveiller (santé « warning »)                             |
| `--danger`          | `#F87171`          | Critique, suppression                                        |
| `--success`         | `#4ADE80`          | Rétabli, réussi                                              |
| `--border(-strong)` | blanc à 9 % / 16 % | Lignes fines des panneaux                                    |

Les couleurs des contextes (pastilles) viennent de la table `contexts` et ne servent qu'aux pastilles et aux bords d'agenda : jamais pour du texte courant.

Contrastes vérifiés (WCAG AA, 4,5:1 minimum) : `--muted` sur `--bg` ≈ 5,8:1 ; `--text-soft` ≈ 9,6:1 ; `--accent` ≈ 11:1 ; `--danger` ≈ 7,2:1.

## Typographie

- **Inter** (variable) pour l'interface, **JetBrains Mono** pour les chiffres, heures, étiquettes et identifiants (classe `.mono`).
- Servies par SYLAS (`src/app/fonts.ts`, `next/font/local`) : aucun appel à Google Fonts.
- Étiquettes de panneau en petites capitales espacées (`.lbl`), précédées de `◢`.

## Grille et panneaux

- `.g` : grille de 12 colonnes ; `.s2` à `.s12` : largeur d'un panneau. Sur iPhone, une seule colonne, les plus urgents en haut.
- `.panel` : lignes fines, coins marqués (`--radius: 0`), titre `h2.lbl`. Composant `<Panel id title aside span>` : le titre est relié au panneau (`aria-labelledby`).
- Salle de contrôle : 12 à 16 panneaux visibles d'un coup sur grand écran à terme ; le cockpit du lot 00 n'affiche que des données réelles du socle.

## Composants (`src/components/hud.tsx`)

| Composant     | Rôle                                                                  |
| ------------- | --------------------------------------------------------------------- |
| `Panel`       | Panneau titré du cockpit                                              |
| `StatusDot`   | Pastille d'état `ok` / `warning` / `critical` / `unknown`, avec texte |
| `ContextChip` | Pastille d'un contexte (couleur + nom)                                |
| `Orb`         | L'orbe SYLAS : respire au repos (`idle`), s'anime quand il réfléchit  |
| `Empty`       | État vide honnête (« aucun connecteur branché pour l'instant… »)      |

Classes utilitaires : `.stack` (pile verticale), `.cluster` (ligne qui passe à la ligne), `.btn` (`.primary`, `.small`, `.danger`), `.input`, `.field`, `.chip`, `.alert[data-tone]`, `.table` (colonne secondaire masquée sur téléphone : `.wide-only` ; ce qui la remplace, visible seulement sur téléphone : `.narrow-only`), `.list`, `.row`, `.tiny`, `.muted`, `.soft`, `.sr` (lecteurs d'écran seulement).

Graphiques (lot 4, `.chart`, `.chart-tick`, `.chart-value`, `.chart-tip`) : une série = un trait de 2 px dans l'accent, un voile à 10 %, un point final cerclé de la couleur du panneau, la valeur de fin écrite à côté ; grille et axes en filets du ton des bordures ; le texte garde les encres du texte, jamais la couleur de la série. Survol ou flèches du clavier : un réticule et une bulle (valeur d'abord, mois ensuite) ; « Voir les valeurs » ouvre le tableau, pour lire sans survol. Exemple : `src/components/finances/net-worth-chart.tsx`.

## Mouvement

L'orbe et les points d'état respirent doucement. `prefers-reduced-motion` coupe toutes les animations.

## Accessibilité (WCAG 2.2 AA)

- Un `h1` par page (caché visuellement sur le cockpit) ; titres de panneaux en `h2`.
- Lien « Aller au contenu », focus toujours visible (contour cyan), cibles d'au moins 44 px.
- Palette ⌘K : motif combobox + listbox de l'ARIA APG, entièrement au clavier.
- Les états ne reposent jamais sur la couleur seule : texte ou icône à côté.
- Les tests de bout en bout passent axe (règles WCAG 2.0/2.1/2.2 A et AA) sur l'installation, la connexion, le cockpit et la fiche d'un élément. axe ne remplace pas un essai avec VoiceOver.

## À venir

Thème clair pour le plein jour (jetons à redéfinir sous `[data-theme="light"]`), version iPhone de la maquette, orbe qui pulse au rythme de la voix (lot 2).
