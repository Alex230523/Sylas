# Installer SYLAS sur un serveur (profil Cloud-lite)

Pour l'usage de tous les jours et les proches, en attendant le NAS ([ADR 0043](../decisions/0043-profils-de-deploiement.md)) : un **Hetzner CX23** (2 vCPU, 4 Go, 40 Go, Nuremberg ou Helsinki), 5,99 € HT soit **7,25 € TTC par mois** (prix du 15/12/2026, à revérifier à la commande). Le serveur n'expose **aucun port** : on y entre par Tailscale, comme dans SYLAS. Durée : une heure et demie.

> **Une dépense** : commander le serveur engage 7,25 € par mois. C'est la décision d'Alex ; ne rien commander à sa place.

## 1. Commander le serveur

1. [Console Hetzner Cloud](https://console.hetzner.cloud) → nouveau projet « SYLAS » → **Add Server** : emplacement **Nuremberg** ou **Helsinki** (Union européenne), image **Ubuntu 24.04**, type **CX23**, une **clé SSH** (celle du Mac, `~/.ssh/id_ed25519.pub`), sans sauvegardes Hetzner (la sauvegarde part sur Google Drive).
2. Noter l'adresse IP publique.

## 2. Préparer le système

Depuis le Mac, une seule fois par l'adresse publique :

```bash
ssh root@<adresse IP>
apt update && apt upgrade -y && apt install -y unattended-upgrades git
curl -fsSL https://get.docker.com | sh
curl -fsSL https://tailscale.com/install.sh | sh
tailscale up --ssh --hostname sylas-hote
```

`sylas-hote` est la machine elle-même (pour l'administrer) ; `sylas`, l'application, viendra avec son propre conteneur Tailscale.

## 3. Fermer le serveur à Internet

Console Hetzner → **Firewalls** → nouveau pare-feu **sans aucune règle entrante**, appliqué au serveur. Tailscale passe quand même (il sort, il n'entre pas). Vérifier depuis le Mac : `ssh root@sylas-hote` marche, `ssh root@<adresse IP>` ne répond plus.

## 4. Installer SYLAS

```bash
ssh root@sylas-hote
mkdir -p /srv/sylas && cd /srv/sylas
git clone https://github.com/Alex230523/Sylas.git app
cd app/deploy
cp .env.example .env && chmod 600 .env
```

Dans `.env` : décommenter `COMPOSE_FILE=compose.yaml:compose.cloud-lite.yaml`, puis les mêmes réglages que sur le Mac ([installer-sur-le-mac.md](installer-sur-le-mac.md), étape 2), avec `COMPOSE_PROFILES=finances` si Actual est déjà en recette.

- **Première installation** (rien sur le Mac) : étapes 3 à 7 de [installer-sur-le-mac.md](installer-sur-le-mac.md), les commandes sont les mêmes.
- **SYLAS tourne déjà sur le Mac** : ne PAS générer de secrets ; suivre [changer-d-hote.md](changer-d-hote.md), qui reprend les données du Mac.

## 5. Le compter dans le budget

Réglages › Budget › Coûts fixes : « Serveur Hetzner CX23 », hébergement, **7,25 €**. La part de l'IA reste à 2,50 € ; le total prévu est de 9,75 € par mois.

## 6. Entretien

- Mises à jour de SYLAS : [mises-a-jour.md](mises-a-jour.md) (`/srv/sylas/app` à la place du dossier du NAS).
- Mises à jour du système : `unattended-upgrades` applique les correctifs de sécurité seul ; un `apt upgrade` et un redémarrage par mois, avec le rituel.
- Mémoire : après une semaine, `docker stats --no-stream` ; ajuster les plafonds de `deploy/compose.cloud-lite.yaml` si un service frôle le sien.

## En cas de problème

| Symptôme                                     | Piste                                                                                                    |
| -------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| Plus d'accès SSH après le pare-feu           | Console Hetzner → le serveur → **Console** (accès d'urgence dans le navigateur), puis `tailscale status` |
| Un service redémarre en boucle (`OOMKilled`) | Son plafond de mémoire est trop bas : le monter dans `compose.cloud-lite.yaml`, ou couper un profil      |
| L'offre CX23 n'est pas disponible            | Ne rien prendre de plus cher sans l'accord d'Alex : un serveur plus cher fait dépasser le budget         |
