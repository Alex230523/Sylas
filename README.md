# SYLAS

Plateforme de gestion personnelle d'Alex : agenda, tâches, mails triés par l'IA, CRM, santé, finances, sport, voyages, Homestead… réunis dans **une seule base** et une page « Aujourd'hui » qui montre la journée d'un coup d'œil. SYLAS tourne en Docker sur une machine d'Alex (son Mac, puis un serveur européen, puis son NAS : [ADR 0043](docs/decisions/0043-profils-de-deploiement.md)) et n'est joignable **que par Tailscale** : aucun port ouvert sur Internet.

> **Masterplan 2.0 (15 décembre 2026)** : fichier directeur [docs/MASTERPLAN.md](docs/MASTERPLAN.md). Lot 13 « Remise à plat » : budget de 10 € par mois en euros, IA comprise, réservé avant chaque appel (Réglages › Budget). Lot 14 « Cloud-lite » : installer SYLAS sur le Mac ([runbook](docs/runbooks/installer-sur-le-mac.md)) ou sur un serveur ([runbook](docs/runbooks/installer-sur-un-serveur.md)), sauvegardes sur Google Drive.
>
> **État : lots 00 « Socle et sécurité », 01 « Agenda et tâches », 02 « Mails et IA », 03 « CRM, santé, documents », 04 « Finances », 05 « Sport et journal », 06 « Mémoire de vie » et 07 « Notes et Homestead » en recette.** Agenda synchronisé dans les deux sens avec Apple Calendar, tâches avec urgence calculée et saisie rapide en français ; boîte unifiée Gmail + Workspace + Outlook triée par Claude, réponses validées par Alex ; assistant SYLAS (chat, voix, « Dis Siri, SYLAS ») qui propose et ne fait rien seul ; centre d'automatisations ; méga hub des applications (contrat SYLAS) ; CRM relié aux contacts iCloud, santé chiffrée, documents (coffre chiffré et Paperless-ngx) ; finances avec Actual Budget (banques par Enable Banking, catégories classées par Claude quand il est sûr, revue du mois, patrimoine) ; sport (séances d'Apple Santé, arrivée à la salle, rotation, forme du jour, objectifs, matériel, Strava affiché) et journal (habitudes, journée notée, texte chiffré) ; voyages (itinéraire, checklist, budget, photos d'Immich, carte hors ligne, carnet) et Hall of Fame (billets rangés depuis les mails, trophées automatiques, bucket list, objectifs de l'année, frise, récap) ; notes (éditeur à blocs, [[liens]] et rétroliens, modèles, notes de réunion, mémo dicté sur l'iPhone et son compte rendu, recherche par le sens sur le NAS, citation du jour) et Homestead (espaces × systèmes × phases × budget, dépenses reliées, potager, terrains notés depuis les alertes mail, dossier de transmission). Les autres modules (inventaire, maison connectée…) arrivent lot par lot, chacun après la recette du précédent. Feuille de route : [docs/lots](docs/lots/README.md).

| Principe                         | En pratique                                                                                                                                                           |
| -------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Même stack que Parasport Manager | Next.js 16, React 19, TypeScript strict, PostgreSQL 18 sans ORM, Better Auth, Zod, Vitest, Playwright ([ADR 0001](docs/decisions/0001-stack-et-methode.md))           |
| Un cœur indépendant du framework | La logique vit en TypeScript pur dans `src/lib`, `src/connectors`… ; Next.js n'est qu'une couche d'écrans ([ADR 0002](docs/decisions/0002-coeur-independant.md))      |
| Tout est relié                   | Chaque élément (tâche, mail, personne, transaction…) peut être lié à n'importe quel autre et porte un contexte ([ADR 0004](docs/decisions/0004-elements-et-liens.md)) |
| Rien n'est exposé                | Tailscale + Caddy sur le NAS, passkey + TOTP, sessions courtes ([docs/SECURITE.md](docs/SECURITE.md))                                                                 |
| L'IA propose, Alex valide        | Toute action qui sort de SYLAS attend un clic ; tout est tracé dans le journal d'audit                                                                                |
| Sauvegardes testées              | Dump nocturne chiffré vers une Storage Box, test de restauration automatique chaque mois ([ADR 0010](docs/decisions/0010-sauvegardes.md))                             |

## Démarrer en local (5 minutes)

Prérequis : Node.js 22 (`.nvmrc`), npm 10. Docker est facultatif.

```bash
npm ci
cp .env.example .env.local
npm run keys:generate          # copier les valeurs affichées dans .env.local
npm run db:local               # PostgreSQL 18 embarqué (laisser tourner dans un terminal)
npm run db:migrate             # dans un autre terminal
npm run demo:seed              # facultatif : éléments fictifs pour essayer ⌘K et les liens
npm run dev                    # http://localhost:3000 → écran d'installation
```

L'écran d'installation demande le `SYLAS_SETUP_TOKEN` de `.env.local`, crée le compte, puis exige une **passkey et le second facteur TOTP** avant d'ouvrir le cockpit. Pas à pas détaillé, Docker et dépannage : [docs/GUIDE-LOCAL.md](docs/GUIDE-LOCAL.md).

## Commandes

| Commande                                              | Rôle                                                                                                                                           |
| ----------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run dev`                                         | Serveur de développement sur http://localhost:3000                                                                                             |
| `npm run build` / `npm start`                         | Construction de production puis serveur autonome (le même que l'image Docker)                                                                  |
| `npm run worker`                                      | Worker : santé du système, connecteurs et envois, tri des mails, centre d'automatisations, notifications push                                  |
| `npm run check`                                       | Lint + mise en forme + types + tests unitaires (à lancer avant chaque commit)                                                                  |
| `npm run test:integration`                            | Tests contre un vrai PostgreSQL 18 (une base jetable par fichier)                                                                              |
| `npm run test:e2e`                                    | Parcours dans Chrome : installation, passkey virtuelle, ⌘K, tâches, agenda ; mails, assistant, Siri, automatisations, méga hub (faux services) |
| `npm run db:local`                                    | PostgreSQL 18 embarqué pour le développement (sans Docker)                                                                                     |
| `npm run db:migrate` / `db:status` / `db:new <sujet>` | Migrations SQL : appliquer, état, nouvelle migration                                                                                           |
| `npm run db:check-auth`                               | Vérifie que le schéma correspond à ce qu'attend Better Auth                                                                                    |
| `npm run demo:seed`                                   | Données fictives : agenda, tâches, boîte mail, méga hub, assistant, contacts, santé et coffre de démonstration (refusé en production)          |
| `npm run ai:eval -- …`                                | Jeu de test du tri des mails contre la vraie API Claude ([runbook](docs/runbooks/cle-claude-et-budget.md))                                     |
| `npm run import:notion -- …`                          | Import des tâches de Notion, en lecture seule ([runbook](docs/runbooks/importer-depuis-notion.md))                                             |
| `npm run keys:generate`                               | Secrets neufs (`-- --files deploy/secrets` pour le NAS)                                                                                        |
| `npm run owner:status`                                | État du compte : second facteur, passkeys, sessions, dernières connexions                                                                      |
| `npm run owner:recovery`                              | Accès d'urgence depuis la console du NAS ([runbook](docs/runbooks/acces-d-urgence.md))                                                         |

## Où est quoi

```
src/
├── app/            Pages et routes API Next.js (minces : elles appellent le cœur)
├── components/     Interface React (design system « clair et calme »)
├── server/         Colle entre Next.js et le cœur : session, runtime, outils HTTP
├── proxy.ts        Politique de sécurité du contenu (nonce par requête)
├── lib/            Le socle, sans Next.js : base, auth, chiffrement, éléments, liens,
│                   journal d'événements, audit, recherche, notifications, santé
├── connectors/     Connecteurs : Apple Calendar (deux sens), Parasport Manager, import Notion ;
│                   Gmail, Outlook (OAuth), applications du méga hub (contrat SYLAS), GitHub ;
│                   contacts iCloud, Paperless-ngx (lot 3) ; Actual Budget (lot 4) ; Strava (lot 5) ;
│                   Immich (lot 6) ; service d'empreintes du NAS, import Notion des notes (lot 7) ;
│                   Open Library, import Notion de la bibliothèque (lot 8) ; Home Assistant (lot 9)
├── domains/        Modules métier, un dossier par module : tasks/, calendar/ (lot 1) ;
│                   mail/, assistant/, hub/ (lot 2) ; crm/, health/, documents/ (lot 3) ;
│                   finances/ (lot 4) ; sport/, journal/ (lot 5) ; travel/, halloffame/ (lot 6) ; notes/, homestead/ (lots 7, 10, 11 et 12) ;
│                   inventory/ (lot 8) ; home/, streameo/ (lot 9)
├── automations/    Centre d'automatisations : moteur, règles de SYLAS et d'Alex
└── ai/             Claude : passerelle unique, prompts versionnés, jeu de test du tri
packages/           Contrat SYLAS du méga hub (schémas Zod partagés avec les applications)
db/migrations/      SQL numérotés, jamais modifiés après application
scripts/            Worker, migrations, outils d'exploitation
tests/              Unitaires, intégration (PostgreSQL), bout en bout (Playwright)
deploy/             Docker Compose (base + surcharges Mac et serveur), Caddy, sauvegardes restic
docs/               Cahier des charges, lots, recette, décisions (ADR), runbooks
mcp/                Serveur MCP pour Claude Desktop / Claude Code (prévu, après le lot 2)
```

Chaque dossier a son `README.md` qui explique son rôle et ses règles. Point d'entrée de la documentation : [docs/README.md](docs/README.md).

## Installer SYLAS

Trois hôtes, la même pile Docker ([ADR 0043](docs/decisions/0043-profils-de-deploiement.md)) : le Mac ([installer-sur-le-mac.md](docs/runbooks/installer-sur-le-mac.md)), un serveur Hetzner ([installer-sur-un-serveur.md](docs/runbooks/installer-sur-un-serveur.md)) ou le NAS ([installer-sur-le-nas.md](docs/runbooks/installer-sur-le-nas.md)). Sauvegardes sur Google Drive ([sauvegarde-google-drive.md](docs/runbooks/sauvegarde-google-drive.md)) ou sur une Storage Box ; passer d'un hôte à l'autre : [changer-d-hote.md](docs/runbooks/changer-d-hote.md).

## Contribuer

Méthode Parasport Manager : un lot = une branche = une pull request, validée par la CI puis par la recette d'Alex. Conventions, définition de « terminé » et ajout d'un module, d'une migration ou d'un connecteur : [CONTRIBUTING.md](CONTRIBUTING.md). Règles pour les agents de code : [AGENTS.md](AGENTS.md).
