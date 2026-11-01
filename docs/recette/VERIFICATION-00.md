# Recette du lot 00 — Socle et sécurité

## 1. Vérifié automatiquement (31 octobre 2026)

Sur la machine de développement (Node.js 22.23, PostgreSQL 18.6 embarqué, Chrome for Testing 153), branche `lot-00-socle` :

| Contrôle                                            | Commande                                               | Résultat                                                                                                                                           |
| --------------------------------------------------- | ------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| Lint, mise en forme, types                          | `npm run check`                                        | Aucune erreur (ESLint, Prettier, TypeScript strict)                                                                                                |
| Tests unitaires                                     | `npm test`                                             | 8 fichiers, 61 tests réussis                                                                                                                       |
| Migrations appliquées deux fois                     | `npm run db:migrate` ×2, `npm run db:status`           | 7 migrations « appliquée » ; la seconde exécution n'applique rien                                                                                  |
| Schéma d'authentification                           | `npm run db:check-auth`                                | Conforme à Better Auth 1.7.14                                                                                                                      |
| Données de démonstration deux fois                  | `npm run demo:seed` ×2                                 | 11 éléments et 5 liens, puis 0 et 0 (aucun doublon)                                                                                                |
| Tests d'intégration (PostgreSQL 18, bases jetables) | `npm run test:integration`                             | 6 fichiers, 64 tests réussis                                                                                                                       |
| Construction de production                          | `npm run build` (dans `npm run test:e2e`)              | Réussie (Next.js 16.4.3, serveur autonome)                                                                                                         |
| Parcours de bout en bout + axe                      | `npm run test:e2e`                                     | 8 tests réussis ; aucune violation WCAG 2.2 AA sur installation, connexion, cockpit, fiche d'élément                                               |
| Dépendances de production                           | `npm audit --omit=dev`                                 | 0 vulnérabilité                                                                                                                                    |
| Worker                                              | `npm run worker` (12 s)                                | Battement de cœur, 5 sondes et transitions d'état, notifications créées, curseur du journal avancé, écoute LISTEN active, arrêt propre sur SIGTERM |
| Image worker (dépendances de production seules)     | `npm ci --omit=dev` puis `node --import tsx scripts/…` | `migrate --status`, `owner-status`, `check-auth-schema` et le worker fonctionnent                                                                  |
| Scripts de sauvegarde                               | `shellcheck`                                           | Aucun avertissement                                                                                                                                |
| Fichiers Docker Compose et CI                       | `docker compose config`, `actionlint`                  | Valides                                                                                                                                            |
| Écrans                                              | Captures grand écran et iPhone (390 px)                | Cockpit, sécurité, journal, connecteurs, réglages, fiche d'élément, palette ⌘K conformes au design HUD                                             |

**Intégration continue** (GitHub Actions, 1er novembre 2026) : les trois jobs de la pull request sont verts. Ils couvrent la vérification complète (lint, types, tests, migrations, build, audit), le bout en bout (8 parcours) et les images Docker : construction, démarrage de la pile jusqu'à `"worker":"ok"`, sauvegarde puis test de restauration réussis. Le premier passage a révélé un défaut de la CI elle-même : le rapport ESLint était écrit dans le dépôt, puis Prettier le vérifiait et échouait. C'est corrigé : le rapport va maintenant dans le dossier temporaire du runner.

Ce que les tests prouvent notamment : journal d'événements lu sans trou même avec une transaction lente ; audit en ajout seul (UPDATE, DELETE, TRUNCATE refusés) ; un seul compte possible ; inscription publique coupée ; mot de passe seul sans session ; TOTP, codes de récupération à usage unique, remplacement du TOTP ; limitation des tentatives ; alerte « nouvel appareil » ; accès d'urgence ; recherche française sans accents et tolérante aux fautes ; liens symétriques sans doublon ; connecteurs tout ou rien, verrou, délai, réautorisation, secrets chiffrés liés à leur connecteur ; alertes de santé aux seuls changements d'état ; appareils push oubliés après 10 échecs ou retirés à la main.

## Limites de cette vérification

- **Images Docker** : non construites sur la machine de développement (Docker Hub inaccessible depuis cet environnement). Elles ont été vérifiées par la CI (paragraphe ci-dessus).
- **Tailscale, Caddy, Storage Box, notifications sur l'iPhone, Face ID** : impossibles à vérifier hors du NAS ; c'est l'objet de la partie 2.
- `npm audit` complet : 16 alertes « modérées » dans la chaîne de développement d'ESLint (`minimatch` < 11.0.1), sans effet sur l'application livrée ; à revoir quand ESLint publiera une version corrigée.
- axe ne remplace pas un essai avec VoiceOver.

## 2. À vérifier par Alex sur le NAS et l'iPhone

Installation : [runbooks/installer-sur-le-nas.md](../runbooks/installer-sur-le-nas.md). Cocher chaque ligne ; noter tout écart sous « Remarques ».

### Accès

- [ ] `docker compose ps` : tous les services tournent, `migrate` est « exited (0) ».
- [ ] iPhone **avec** Tailscale : `https://sylas.<tailnet>.ts.net` s'ouvre, cadenas valide.
- [ ] iPhone **sans** Tailscale (4G) : SYLAS est injoignable (VPN obligatoire).
- [ ] Depuis le réseau de la maison sans Tailscale : SYLAS ne répond pas sur l'adresse IP locale du NAS (ports 3000 et 5432 fermés, aucune page SYLAS).
- [ ] `https://sylas.<tailnet>.ts.net/api/health` affiche `"worker":"ok"` et rien d'autre.

### Compte et sécurité

- [ ] `/installation` refuse un mauvais jeton (les champs restent remplis), puis crée le compte avec le bon.
- [ ] Le cockpit reste fermé tant que TOTP **et** passkey ne sont pas configurés.
- [ ] TOTP enrôlé avec l'app de l'iPhone ; les 10 codes de récupération sont dans Bitwarden.
- [ ] Passkey Face ID sur l'iPhone, Touch ID sur le Mac ; connexion par passkey sans saisir l'email.
- [ ] Connexion par mot de passe : le code TOTP est toujours demandé ; un mauvais code est refusé.
- [ ] Un code de récupération fonctionne une fois, pas deux.
- [ ] Première connexion depuis le Mac : l'iPhone reçoit « Connexion depuis un nouvel appareil ».
- [ ] Réglages › Sécurité : « Cet appareil » apparaît sur la bonne session ; « Déconnecter les autres appareils » fonctionne.
- [ ] Le jeton d'installation est vidé (`secrets/sylas_setup_token`) et `/installation` renvoie vers la connexion.

### Fonctions du socle

- [ ] SYLAS installé sur l'écran d'accueil ; Réglages › Notifications : notification de test reçue **sur l'écran verrouillé**.
- [ ] Réglages › Contextes : comparés aux « Areas » de Notion, ajoutés ou renommés si besoin.
- [ ] Réglages › Modules : 20 modules, le socle ne se coupe pas, les modules à venir ne s'activent pas.
- [ ] Connecteurs : le catalogue des 15 connecteurs prévus s'affiche.
- [ ] ⌘K (Mac) : les commandes ouvrent les pages ; « déconnecter » déconnecte.
- [ ] Journal et Journal d'audit : les actions ci-dessus y figurent (connexions avec adresse Tailscale 100.x.y.z).

### Santé, sauvegardes, surveillance

- [ ] `backup.sh manual` puis `restore-test.sh` réussis ; cockpit › Système : sauvegarde et test de restauration au vert.
- [ ] `docker compose run --rm backup restic snapshots --host sylas` liste l'instantané (dépôt sur la Storage Box).
- [ ] `docker compose stop worker` : au bout de 3 minutes, `/api/health` affiche `"worker":"stale"` et Uptime Kuma alerte ; `docker compose start worker` : retour à la normale.
- [ ] Alerte disque : dans `deploy/.env`, `SYLAS_DISK_WARNING_PERCENT=95` et `SYLAS_DISK_CRITICAL_PERCENT=90`, puis `docker compose up -d worker` → notification push « Espace disque : … » (5 minutes au plus) ; remettre 15 et 5 → notification « rétabli ».
- [ ] Le lendemain matin : sauvegarde nocturne réussie (cockpit, `docker compose logs backup`).

### Secours (une fois)

- [ ] Réglages › Notifications : abonner le Mac puis le « Retirer » depuis l'iPhone.
- [ ] `docker compose run --rm worker npm run owner:recovery` (sans option) affiche l'avertissement et ne change rien.
- [ ] Bitwarden contient tous les fichiers de `secrets/`, la clé du dossier chiffré, les codes de récupération ; contact d'urgence Bitwarden désigné.
- [ ] Hygiène : double authentification Tailscale et NAS, UGREENlink coupé, UPnP coupé sur la box, onduleur branché.

### Dans le trimestre

- [ ] Restauration complète sur une machine vierge ([tester-la-restauration.md](../runbooks/tester-la-restauration.md)), notée dans l'historique du runbook.

## Remarques

_(à compléter pendant la recette)_

## Validation

- [ ] Lot 00 validé par Alex le ………… — la pull request peut être fusionnée et le lot 01 (agenda et tâches) peut commencer.
