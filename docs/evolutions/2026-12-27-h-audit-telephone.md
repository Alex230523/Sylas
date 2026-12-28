# Audit du 27/12 : sur téléphone, le contenu avant les menus

- **Date** : 27 décembre 2026
- **Branche** : `claude/audit-telephone`, partie de `main` (`c8272757`).
- **Demande d'Alex** : corriger ce que l'audit du 27/12 a trouvé. Ici les constats G1 et G2 (graphique, téléphone).

## Ce qui change sur téléphone

| Écran                                                                    | Avant                                                                                    | Maintenant                                                                                                                 |
| ------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| Onglets d'un module (Voyages : 9, Santé : 6, Contacts : 6, Finances : 4) | 2 ou 3 lignes avant le titre                                                             | une ligne qui défile de côté ; l'onglet courant est amené dans la partie visible ; un fondu sur le bord dit qu'il en reste |
| Onglets d'une page (vues des tâches, des contacts, périodes…)            | 2 ou 3 lignes                                                                            | une ligne qui défile                                                                                                       |
| Mails                                                                    | la page s'ouvrait sur la liste des dossiers ; aucun mail à l'écran                       | la page s'ouvre sur les mails ; un bouton « Vue : À traiter ▾ » ouvre les dossiers et se referme quand on en choisit un    |
| Messages                                                                 | le second menu (Non lus, Mentions, plateformes, projets) passait avant les conversations | menu replié d'office ; « Afficher le menu » l'ouvre, il se referme quand on choisit une entrée                             |
| Contacts                                                                 | six raccourcis sur trois lignes                                                          | une ligne qui défile                                                                                                       |

Même comportement sur tablette pour Mails et Messages (sous 1 024 px, là où le menu passait déjà au-dessus).

## Ce qui ne change pas

- **Ordinateur** : rien. Le menu des Mails reste à gauche, celui de Messages garde son bouton et son choix mémorisé, les onglets ne défilent pas.
- Le choix « menu masqué » de Messages sur ordinateur n'est ni lu ni modifié par le téléphone.

## Comment c'est fait

- `src/components/scroll-tabs.tsx` : la barre d'onglets (`ScrollTabs`). `ModuleTabs` (menu), `TabLinks` (`hud.tsx`) et onze barres écrites à la main l'utilisent.
- `src/components/mail/nav-toggle.tsx` : le bouton et le corps du menu des Mails.
- `src/components/messages/layout.tsx` : la largeur est lue avec `useSyncExternalStore` ; avant l'hydratation, la feuille de style cache le menu sur téléphone pour qu'il n'apparaisse pas un instant.
- `globals.css` : règles sous 700 px (onglets, raccourcis) et sous 1 024 px (menus).
- Exception : les onglets du résumé de Messages gardent le retour à la ligne. Leur rangée prend la largeur de son contenu ; sur une seule ligne, ils élargissaient la carte au-delà de l'écran (vu pendant la vérification, corrigé avant la pull request).

## Vérifié

- Parcours `telephone` (390 px, puis 1 440 px) : hauteur des barres, onglet courant visible, menus fermés puis ouverts puis refermés, aucun débordement de la page, axe sur chaque écran.
- Le même parcours passe sur quatorze pages et échoue si un contenu est coupé au bord droit de l'écran.
- Captures avant et après regardées (voir la pull request).
- `npm run check`, `npm run test:integration`, chaîne de bout en bout complète en UTC.

## Non fait (constats voisins de l'audit)

- Le texte d'introduction d'une page (`.page-intro`) prend encore 3 à 5 lignes sur téléphone avant le contenu : le raccourcir ou le replier est un choix d'écriture, laissé à Alex.
- Non vérifié sur un vrai iPhone ni dans Safari.
