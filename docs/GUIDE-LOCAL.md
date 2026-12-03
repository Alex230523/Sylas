# Guide local

Faire tourner SYLAS sur un ordinateur de développement, avec les mêmes garanties que sur le NAS.

## 1. Prérequis

- **Node.js 22** (la version exacte est dans `.nvmrc` : `nvm use`) et npm 10.
- Git.
- Docker : facultatif (une base PostgreSQL embarquée est fournie).
- Chrome ou Chromium pour les tests de bout en bout (installé par Playwright).

## 2. Dépendances

```bash
npm ci
```

Toujours `npm ci` (versions exactes du `package-lock.json`), jamais `npm install` sans raison.

## 3. Base de données PostgreSQL 18

Au choix :

```bash
npm run db:local           # PostgreSQL 18 embarqué dans .local/postgres, sur 127.0.0.1:5432
# ou
docker compose up -d       # même chose dans Docker (compose.yaml à la racine)
```

Les deux créent la base `sylas` (utilisateur `sylas`, mot de passe `sylas_local_only`, réservé au développement) en **UTF-8 avec la locale `builtin`**, comme sur le NAS. C'est indispensable : avec une base en `SQL_ASCII` ou une locale `C`, la recherche coupe « Réunion » en « r » et « union ». La migration 0001 refuse de s'appliquer sur une base mal créée.

`npm run db:local` reste au premier plan : le laisser tourner dans un terminal (Ctrl+C l'arrête proprement).

## 4. Configuration

```bash
cp .env.example .env.local
npm run keys:generate
```

Recopier dans `.env.local` les valeurs affichées (`BETTER_AUTH_SECRET`, `SYLAS_ENCRYPTION_KEYS`, `SYLAS_SETUP_TOKEN`, clés VAPID). Garder `SYLAS_URL=http://localhost:3000` : les passkeys refusent une adresse IP comme `127.0.0.1`. Chaque variable est expliquée dans `.env.example`.

## 5. Migrations et données de démonstration

```bash
npm run db:migrate       # applique db/migrations
npm run db:status        # état de chaque migration
npm run db:check-auth    # schéma conforme à Better Auth ?
npm run demo:seed        # données fictives : éléments reliés, agenda, tâches, mails triés, méga hub, assistant, contacts, santé, coffre (rejouable sans doublon)
```

## 6. Lancer SYLAS

```bash
npm run dev       # http://localhost:3000
npm run worker    # dans un autre terminal : santé, connecteurs, tri des mails, automatisations, notifications push
```

Premier passage :

1. http://localhost:3000 redirige vers **/installation** : saisir le jeton `SYLAS_SETUP_TOKEN`, un prénom, un email et un mot de passe de 12 caractères ou plus.
2. SYLAS ouvre **Réglages › Sécurité** : activer le second facteur (scanner le QR code avec une application d'authentification, puis saisir un code) et ajouter une passkey (Touch ID, Windows Hello ou le gestionnaire de mots de passe du navigateur).
3. Le cockpit s'ouvre. ⌘K (ou Ctrl+K) lance la recherche et les commandes.

État du compte à tout moment : `npm run owner:status`.

Repartir de zéro : arrêter `db:local`, supprimer `.local/postgres`, relancer `db:local` puis `db:migrate`.

### Mails, IA et méga hub (lot 2)

- **Sans clé Claude, tout fonctionne sauf l'IA** : les mails arrivent « tri en attente », l'assistant et les textes de SYLAS attendent. Les données de `demo:seed` sont déjà triées, de quoi travailler sur les écrans sans rien dépenser.
- **Avec une clé** : Réglages › IA, ou `ANTHROPIC_API_KEY` dans `.env.local` (elle passe alors devant). Chaque appel est réel et payant : régler un petit plafond du mois dans Réglages › IA. Pas à pas : [runbook clé Claude](runbooks/cle-claude-et-budget.md).
- **`SYLAS_ENCRYPTION_KEYS` est indispensable** : clé Claude, jetons des boîtes mail, clés des applications et du méga hub sont chiffrés avec elle.
- **Boîtes mail** : l'URI de redirection OAuth à déclarer chez Google ou Microsoft est affichée dans Réglages › Mails ; en local, `http://localhost:3000/api/mail/oauth/retour`. Pas à pas : runbooks [Gmail](runbooks/brancher-gmail.md) et [Outlook](runbooks/brancher-outlook.md).
- **Une application au méga hub** : son adresse et sa clé SYLAS ([contrat](../packages/contrat-sylas/README.md)). En local, `http://localhost:…` est accepté ; ailleurs, HTTPS seulement.
- **Jeu de test du tri** (avant de changer un prompt ou un modèle) : `npm run ai:eval -- --details`, avec une vraie clé ; quelques centimes.

## 7. Tests

```bash
npm run check              # lint + types + tests unitaires (rapides, sans base)
npm run test:integration   # base locale requise : chaque fichier crée sa base jetable sylas_…
npm run test:e2e           # construit SYLAS, base jetable, parcours complet dans Chrome
```

- Les tests n'appellent jamais Claude, Open-Meteo, Google, Microsoft ni une vraie application : de faux serveurs répondent à leur place (`tests/support/`). Les tests de bout en bout les lancent sur les ports 3101 à 3103, et SYLAS sur le port 3100 : ces ports doivent être libres.
- Les tests d'intégration et de bout en bout utilisent `DATABASE_URL` uniquement pour **créer et supprimer leurs propres bases** : les données de développement ne sont jamais touchées.
- Sans téléchargement de navigateur possible (réseau filtré) : `SYLAS_E2E_CHROME=/usr/bin/google-chrome npm run test:e2e`.
- Relance rapide sans reconstruire : `SYLAS_E2E_SKIP_BUILD=1 npm run test:e2e`.
- En cas d'échec, la trace Playwright est dans `test-results/` : `npx playwright show-trace test-results/…/trace.zip`.

## 8. Comme en production

```bash
npm run build && npm start     # serveur autonome de Next.js, comme l'image Docker
```

Les images Docker du NAS se construisent avec `docker build --target web .` et `--target worker` ; le déploiement complet est décrit dans [deploy/README.md](../deploy/README.md).

## Dépannage

| Symptôme                                                     | Cause probable et solution                                                                          |
| ------------------------------------------------------------ | --------------------------------------------------------------------------------------------------- |
| `DATABASE_URL est requis`                                    | `.env.local` absent ou incomplet (étape 4)                                                          |
| `La base doit être en UTF-8`                                 | Base créée sans les options de l'étape 3 : la recréer                                               |
| `Migration modifiée après application`                       | Un fichier de `db/migrations` a été modifié : annuler la modification, créer une nouvelle migration |
| La passkey est refusée                                       | Adresse `127.0.0.1` au lieu de `localhost`, ou `SYLAS_URL` différente de l'adresse du navigateur    |
| « Code incorrect » pour le TOTP                              | Heure de l'ordinateur ou du téléphone décalée                                                       |
| `initdb: could not create directory` avec `db:local` en root | Lancer en utilisateur normal, ou donner les droits sur `.local`                                     |
| Le cockpit renvoie toujours vers Sécurité                    | Passkey ou TOTP manquant : les deux sont exigés                                                     |
| `SYLAS_ENCRYPTION_KEYS est requis`                           | Variable absente de `.env.local` (étape 4) : la clé Claude et les connecteurs en ont besoin         |
| « clé API Claude absente »                                   | Pas de clé Claude : Réglages › IA, ou `ANTHROPIC_API_KEY` dans `.env.local`                         |
| « plafond mensuel de l'IA atteint »                          | Relever le plafond dans Réglages › IA, ou attendre le 1er du mois                                   |
| `EADDRINUSE` au lancement de `test:e2e`                      | Un lancement précédent tourne encore (ports 3100 à 3103) : l'arrêter                                |
