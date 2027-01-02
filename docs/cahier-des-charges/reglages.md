# Réglages

Demande d'Alex (01/01/2027) : des réglages plus clairs et plus efficaces, et des règles pour qu'ils le restent. Aucune fonctionnalité n'est retirée : les pages gardent leur adresse et leur contenu.

## Ce qui existe

- **Accueil** (`/reglages`) : une recherche, puis les pages rangées en sept groupes. Chaque ligne mène à sa page ; celles qui dépendent d'un service branché montrent son état (« 2 branchés », « À réautoriser », « Pas branché »).
- **États sans connecteur** (`src/domains/settings/states.ts`) : budget du mois, clé Claude, agents, jetons (avec ceux jamais utilisés), proches, liens de la wishlist, contextes, catégories, modules. Des lectures seulement ; un état illisible est simplement absent.
- **« Ouverts récemment »** : les quatre dernières pages ouvertes depuis l'accueil, gardées dans le navigateur.
- **Fil commun** (`src/components/settings/settings-trail.tsx`, posé par la mise en page des Réglages) : en haut de chaque page de réglage, le retour aux Réglages, le nom du groupe, et « Ouvrir … » vers l'écran que la page règle. Aucune page n'écrit plus son propre retour.
- **« À régler »** : quand une source n'est pas passée, elle est signalée en haut de l'accueil, avec un lien vers le Centre des connecteurs, où l'on relance ou réautorise (un seul endroit pour agir).
- **Registre** : `src/lib/settings/registry.ts` liste les groupes et les pages (adresse, titre, phrase, mots-clés, connecteurs).

## Les sept groupes

Moi · Comptes et services · IA et agents · Modules · Raccourcis et appareils · Partage · Données et système.

## Règles

1. Un réglage n'a qu'un seul endroit. Ailleurs, on met un lien, jamais une copie.
2. Sept groupes, pas plus. Une nouvelle page entre dans un groupe existant.
3. Toute page de réglage est dans le registre, une seule fois, avec une phrase et des mots-clés.
4. Toute ligne de l'accueil dit son état dès que SYLAS le connaît.
5. Ce qui est en panne ou à renouveler remonte dans « À régler ».
6. Réglages = ce qu'on change rarement. Ce qu'on fait tous les jours reste dans le module.
7. Toute page suit quatre étages, dans l'ordre : État, Branchements, Comportement, Avancé (replié).
8. On modifie par un bouton qui ouvre une fenêtre ; le mode d'emploi est derrière un bouton.
9. Tout réglage se trouve par la recherche.
10. Chaque module a un lien vers sa page de réglage, et la page un lien retour.
11. Le sensible (jetons, lecture par Claude, liens publics) demande une connexion récente.
12. Un test (`tests/unit/settings-registry.test.ts`) refuse une page de réglage absente du registre, rangée deux fois, ou sans mots-clés.

Les règles 1, 2, 3, 9 et 12 sont tenues par le code depuis le 01/01/2027. Les règles 4 et 5 le sont pour les services branchés. Les règles 7, 8 et 10 s'appliquent page par page, au fil des étapes suivantes.

## Reste à faire

- États encore absents : Apparence, Sécurité, Notifications, Notes, Fond de carte, Imports, Journaux, Système, Automatisations.
- Fait (01/01/2027) : chaque module mène à sa page de réglage (bouton « Réglages » en tête, règle 10) ; un test le tient.
- Passage des pages aux quatre étages (`SettingsStage`, `SettingsAdvanced` de `src/components/settings/stages.tsx`) : Messages, Système, Mails et dix-neuf pages plus courtes sont faites (01/01/2027). Cinq pages d'un seul bloc n'ont pas d'étages (Apparence, Contextes, Journaux, Modules, Sécurité) : un test tient cette liste, qui ne fait que raccourcir. Un étage sans panneau ne s'affiche pas. L'étage « Avancé » garde le choix de la personne et se déplie quand un lien vise un de ses panneaux.
- Fait (01/01/2027) : la palette ⌘K tient ses réglages du registre (`src/lib/settings/palette.ts`), par le nom ou par un mot-clé ; un test refuse une commande de réglage écrite à la main.
- Règle 8 : modifier par un bouton qui ouvre une fenêtre (`DialogButton` de `src/components/add-menu.tsx`), mode d'emploi derrière un bouton. Fait (01/01/2027) pour les boîtes branchées, « Brancher une boîte » et les signatures de Mails ; le style personnel l'était déjà. Restent les règles et les expéditeurs de Mails, puis les autres pages.
