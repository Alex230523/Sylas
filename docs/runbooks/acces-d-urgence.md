# Accès d'urgence

Deux situations : Alex n'a plus **aucun** moyen de se connecter, ou un **proche de confiance** doit accéder à SYLAS à sa place.

## 1. Alex a tout perdu (passkeys, TOTP, codes de récupération)

L'accès physique au NAS et à son compte administrateur est la preuve d'identité ultime : ce chemin n'existe **que dans la console du NAS**, jamais dans l'interface web.

```bash
ssh admin@<nas>                      # compte administrateur du NAS (double authentification)
cd /volume1/sylas/app/deploy
docker compose run --rm worker npm run owner:recovery -- --confirmer --nouveau-mot-de-passe
```

Le script (`scripts/owner-recovery.ts`, cœur dans `src/lib/auth/recovery.ts`) :

- demande deux fois le nouveau mot de passe, **sans l'afficher** (ne pas ajouter `-T` à `docker compose run`) ;
- supprime toutes les passkeys et le second facteur TOTP ;
- ferme toutes les sessions ;
- écrit `auth.recovery_used` dans le journal d'audit et envoie une alerte critique sur les appareils abonnés.

Sans `--nouveau-mot-de-passe`, le mot de passe actuel est conservé.

Ensuite : se connecter avec email + mot de passe → SYLAS ouvre Réglages › Sécurité → réactiver le TOTP (nouveaux codes de récupération dans Bitwarden) et ajouter une passkey. Le cockpit ne s'ouvre qu'une fois les deux en place.

## 2. Un proche de confiance doit accéder à SYLAS

Cas d'une hospitalisation ou pire. Le plan : **Bitwarden Emergency Access** (accès d'urgence de Bitwarden).

À préparer par Alex, une fois :

1. Choisir un proche de confiance ; l'inviter comme contact d'urgence dans Bitwarden (délai d'attente : 7 jours, pendant lesquels Alex peut refuser).
2. Ranger dans Bitwarden une note « SYLAS — accès d'urgence » avec : l'emplacement du NAS, l'identifiant administrateur du NAS, la clé du dossier chiffré, l'adresse de SYLAS, le mot de passe et les codes de récupération TOTP de SYLAS, et un lien vers ce runbook.
3. Ajouter le proche au tailnet Tailscale **seulement le jour venu** (invitation depuis la console), jamais à l'avance.

Le jour venu, le proche :

1. obtient l'accès au coffre Bitwarden (après le délai) ;
2. installe Tailscale et accepte l'invitation ;
3. se connecte à SYLAS avec le mot de passe + un code de récupération ;
4. si besoin, utilise la partie 1 depuis la console du NAS.

## Après tout accès d'urgence

- Journal d'audit : vérifier `auth.recovery_used` et les connexions qui ont suivi.
- Générer de nouveaux codes de récupération, retirer du tailnet les appareils qui n'ont plus à y être.
