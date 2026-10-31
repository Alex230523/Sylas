# Changer de NAS

NAS mort, volé, ou remplacé par un plus gros. Tout repart de **Bitwarden** (secrets) et de la **Storage Box** (données).

## 1. Si l'ancien NAS a été volé

1. Console Tailscale : **supprimer la machine `sylas`** (elle ne peut plus joindre le tailnet).
2. Changer le mot de passe de la Storage Box et retirer l'ancienne clé SSH (console Hetzner).
3. Considérer tous les secrets comme compromis : en générer de nouveaux après la restauration ([cles-et-secrets.md](cles-et-secrets.md)), changer le mot de passe de SYLAS.

## 2. Installer le nouveau NAS

Suivre [installer-sur-le-nas.md](installer-sur-le-nas.md) jusqu'à l'étape 4 (construction des images), avec deux différences :

- **Étape 5** : ne pas générer de secrets ; recréer `secrets/` à l'identique depuis Bitwarden (mêmes fichiers, même contenu), y compris `storagebox_ssh_key`.
- **Même nom Tailscale** (`TS_HOSTNAME=sylas`) si possible : l'adresse `sylas.<tailnet>.ts.net` ne change pas, et **les passkeys restent valables**. Si l'ancien nom est encore pris dans la console, supprimer d'abord l'ancienne machine.

## 3. Restaurer les données

```bash
docker compose up -d db
docker compose run --rm backup restore.sh latest --confirmer
docker compose up -d
```

## 4. Vérifier

- Connexion par passkey depuis l'iPhone (si le nom a changé : mot de passe + code TOTP, puis nouvelle passkey dans Réglages › Sécurité).
- Notifications : réabonner chaque appareil si les clés VAPID ont changé.
- `docker compose run --rm backup backup.sh manual` puis `restore-test.sh` : la chaîne de sauvegarde repart.
- Recette complète : [VERIFICATION-00.md](../recette/VERIFICATION-00.md), partie NAS.
